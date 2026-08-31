'use strict';

const cds = require('@sap/cds');
const crypto = require('crypto');
const {
  evaluateBid,
  isEffectiveOn,
  isPriorityCode,
  resolvePostingScenarioDetails,
  stringValue,
  upper
} = require('./lib/BidPriorityEngine');
const { resequencePostingBids } = require('./lib/shared/bid-ranking');
const { readBidCodeFullPartTimeCd } = require('./lib/shared/priority-scenario');
const { syncPositiveDisciplineForEmployees } = require('./lib/shared/cpi-integration');
const { getDb } = require('./lib/shared/db');

const PROCESSABLE_DISPOSITIONS = new Set(['Submitted', 'InProcess', 'Hold']);
const COMPLETED_RUN_STATUSES = new Set(['Completed', 'CompletedWithErrors']);
const ACTIVE_RUN_STATUSES = new Set(['Queued', 'Running']);

const asBoolean = (value) => value === true || ['TRUE', '1', 'X', 'YES', 'Y'].includes(upper(value));
const nowIso = () => new Date().toISOString();
const safeJson = (value) => {
  try {
    return JSON.stringify(value);
  } catch (error) {
    return JSON.stringify({ serializationError: error.message });
  }
};

const sha256Json = (value) => crypto
  .createHash('sha256')
  .update(safeJson(value))
  .digest('hex');

const rowsForAuditHash = (rows = []) => [...rows].sort((left, right) => {
  const leftKey = String(left && (left.ID || left.code || left.jobCode_code || left.jobId || '') || '');
  const rightKey = String(right && (right.ID || right.code || right.jobCode_code || right.jobId || '') || '');
  return leftKey.localeCompare(rightKey);
});

/**
 * Keep the run header intentionally compact. The exact per-Bid inputs and rule
 * decisions are retained in EmployeeSnapshots and BidPriorityEvaluations.
 * Persisting the full 9,000+ row reference catalogs in a single OData create
 * exceeded the CAP request-body limit and prevented productive runs from
 * starting. Counts and SHA-256 fingerprints retain an auditable identity for
 * the configuration population without transferring the complete catalogs.
 */
const buildRunConfigurationAudit = ({ configuration, unionSupport, capturedAt, simulationMode }) => ({
  auditFormat: 'COMPACT_V1',
  capturedAt,
  baseScenario: configuration.scenario,
  scenarioDerivation: configuration.scenarioDerivation || null,
  simulationMode,
  ruleSource: configuration.ruleArchive ? {
    type: 'ARCHIVE',
    archiveKey: configuration.ruleArchive.ID,
    archiveLabel: configuration.ruleArchive.archiveLabel,
    committedAt: configuration.ruleArchive.committedAt,
    committedBy: configuration.ruleArchive.committedBy
  } : { type: 'ACTIVE' },
  ruleSets: configuration.requiredScenarios.map((scenario) => {
    const ruleSet = configuration.ruleSetsByScenario[scenario] || {};
    const rules = configuration.rulesByScenario[scenario] || [];
    return {
      scenario,
      version: ruleSet.version || '',
      effectiveFrom: ruleSet.effectiveFrom || null,
      effectiveTo: ruleSet.effectiveTo || null,
      ruleCount: rules.length,
      rulesSha256: sha256Json(rowsForAuditHash(rules))
    };
  }),
  referenceData: {
    jobLOPs: {
      rowCount: (configuration.lopRows || []).length,
      sha256: sha256Json(rowsForAuditHash(configuration.lopRows || []))
    },
    headquarterBidRights: {
      rowCount: (configuration.headquarterRows || []).length,
      sha256: sha256Json(rowsForAuditHash(configuration.headquarterRows || []))
    },
    serviceRepresentativeJobCodes: {
      rowCount: (configuration.serviceRepresentativeRows || []).length,
      sha256: sha256Json(rowsForAuditHash(configuration.serviceRepresentativeRows || []))
    },
    unions: {
      rowCount: (unionSupport.unionRows || []).length,
      sha256: sha256Json(rowsForAuditHash(unionSupport.unionRows || []))
    }
  },
  evidence: 'Exact evaluated Employee/Position/Bid inputs are stored in EmployeeSnapshots; rule-by-rule outcomes are stored in BidPriorityEvaluations.traceJson.'
});

const makeRunId = (prefix = 'BPR') => {
  const compactTimestamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  return `${prefix}-${compactTimestamp}-${cds.utils.uuid().slice(0, 8)}`;
};

const toResult = (run, overrides = {}) => ({
  success: !['Failed'].includes(run && run.status),
  runId: run && run.runId || '',
  runKey: run && run.ID || null,
  postingId: run && run.postingId || '',
  scenario: run && run.scenario || '',
  status: run && run.status || '',
  message: run && (run.message || run.errorMessage) || '',
  totalBids: Number(run && run.totalBids || 0),
  processedBids: Number(run && run.processedBids || 0),
  matchedBids: Number(run && run.matchedBids || 0),
  unmatchedBids: Number(run && run.unmatchedBids || 0),
  errorBids: Number(run && run.errorBids || 0),
  idempotentReplay: false,
  simulationMode: false,
  detailsJson: '',
  ...overrides
});

const one = async (query) => {
  const rows = await query.limit(1);
  return rows && rows[0] || null;
};

const normalizedAsOf = (value) => {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    throw Object.assign(new Error('asOf must be a valid timestamp.'), { statusCode: 400 });
  }
  return date;
};

const isPostingClosedOrExpired = (posting, timestamp = new Date()) => {
  if (posting.status === 'Closed') return true;
  const closeValue = posting.postingCloseDateTime || (posting.endDate ? `${posting.endDate}T23:59:59Z` : '');
  if (!closeValue) return false;
  const closeTime = new Date(closeValue);
  return !Number.isNaN(closeTime.getTime()) && closeTime <= timestamp;
};

const resolvePosting = async (db, postingKey, postingId) => {
  const { Postings } = db.entities;
  const normalizedPostingId = stringValue(postingId);
  const normalizedPostingKey = stringValue(postingKey);
  let posting = null;

  if (normalizedPostingKey) {
    posting = await one(db.read(Postings).where({ ID: normalizedPostingKey, isDeleted: false }));
  }
  if (!posting && normalizedPostingId) {
    posting = await one(db.read(Postings).where({ postingId: normalizedPostingId, isDeleted: false }));
  }
  if (!posting) return null;

  if (normalizedPostingKey && normalizedPostingId && posting.postingId !== normalizedPostingId) {
    throw Object.assign(new Error('postingKey and postingId refer to different Postings.'), { statusCode: 400 });
  }
  return posting;
};

const resolvePrimaryRequisition = async (db, posting) => {
  let requisitionId = posting.requisition_ID;
  if (!requisitionId && db.entities.PostingRequisitions) {
    const primaryLink = await one(
      db.read(db.entities.PostingRequisitions)
        .where({ posting_ID: posting.ID, isPrimary: true, isDeleted: false })
    );
    requisitionId = primaryLink && primaryLink.requisition_ID;
  }
  if (!requisitionId) return null;
  return one(db.read(db.entities.Requisitions).where({ ID: requisitionId, isDeleted: false }));
};

const resolvePrimaryPositionId = async (db, posting, bid) => {
  if (bid.position_positionId) {
    return { positionId: bid.position_positionId, resolution: 'BID_POSITION' };
  }

  const requisition = await resolvePrimaryRequisition(db, posting);
  if (!requisition || !requisition.primaryPosition_positionId) {
    return { positionId: '', resolution: 'UNRESOLVED' };
  }
  return {
    positionId: requisition.primaryPosition_positionId,
    resolution: 'PRIMARY_REQUISITION'
  };
};

const buildSnapshotPayload = ({ runId, snapshotId, runKey, bid, posting, position, positionResolution,
  employee, evaluationScenario, timestamp }) => {
  const payload = {
    ID: snapshotId,
    run_ID: runKey,
    bid_ID: bid.ID,
    posting_ID: posting.ID,
    position_positionId: position && position.positionId || null,
    sourceEmployee_employeeId: employee.employeeId,
    bidEventId: bid.bidEventId || '',
    postingId: posting.postingId || '',
    positionId: position && position.positionId || '',
    employeeId: employee.employeeId,
    snapshotAt: timestamp,
    sourceEmployeeCreatedAt: employee.createdAt || null,
    sourceEmployeeModifiedAt: employee.modifiedAt || null,
    positionResolution,
    snapshotSchemaVersion: 'DB-026',
    bidSubmittedAt: bid.submissionDateTime || null,
    bidDisposition: bid.disposition || '',
    bidARights: asBoolean(bid.aRights),
    postingStatus: posting.status || '',
    postingCloseDateTime: posting.postingCloseDateTime || null,
    postingJobCode: posting.jobCode_code || '',
    postingLaborAgreementDept: posting.laborAgreementDept || '',
    postingPriorityScenario: posting.priorityScenario || '',
    evaluationScenario: evaluationScenario || '',
    positionTitle: position && position.positionTitle || '',
    positionJobCode: position && position.jobCode_code || '',
    positionUnionCode: position && position.union_code || '',
    positionHeadquarterCode: position && position.headquarter_code || '',
    positionLocationCode: position && position.location_code || '',
    positionFullTimePartTime: position && position.fullTimePartTime || '',
    positionWorkSchedule: position && position.workSchedule || '',
    lanId: employee.lanId || '',
    legalFirstName: employee.legalFirstName || '',
    legalLastName: employee.legalLastName || '',
    preferredName: employee.preferredName || '',
    workEmail: employee.workEmail || '',
    personalEmail: employee.personalEmail || '',
    employeeStatus: employee.employeeStatus || '',
    employeeEventReason: employee.employeeEventReason || '',
    employmentType: employee.employmentType || '',
    employeeClass: employee.employeeClass || '',
    company: employee.company || '',
    businessUnit: employee.businessUnit || '',
    division: employee.division || '',
    department: employee.department || '',
    costCenter: employee.costCenter || '',
    supervisorEmployeeId: employee.supervisor_employeeId || '',
    locationCode: employee.location_code || '',
    headquarterCode: employee.headquarter_code || '',
    currentPositionId: employee.currentPosition_positionId || '',
    currentJobCode: employee.currentJobCode_code || '',
    laborAgreementDept: employee.laborAgreementDept || '',
    personnelArea: employee.personnelArea || '',
    personnelSubArea: employee.personnelSubArea || employee.promoDemoArea || '',
    payScaleArea: employee.payScaleArea || '',
    payScaleType: employee.payScaleType || '',
    payScaleGroup: employee.payScaleGroup || '',
    payScaleLevel: employee.payScaleLevel || '',
    currentShift: employee.currentShift || '',
    currentWorkSchedule: employee.currentWorkSchedule || '',
    standardWeeklyHours: employee.standardWeeklyHours || null,
    hireDate: employee.hireDate || null,
    originalHireDate: employee.originalHireDate || null,
    adjustedServiceDate: employee.adjustedServiceDate || null,
    escGoldCircle: asBoolean(employee.escGoldCircle),
    careerStage: employee.careerStage || '',
    probationStatus: asBoolean(employee.probationStatus),
    disciplinaryRestrictionFlag: asBoolean(employee.disciplinaryRestrictionFlag),
    disciplinaryRestrictionDate: employee.disciplinaryRestrictionDate || null,
    recallLayoffStatus: employee.recallLayoffStatus || '',
    rehireEligibility: employee.rehireEligibility || '',
    qualificationProfileId: employee.qualificationProfileId || '',
    requiredCertificationFlags: employee.requiredCertificationFlags || '',
    licenseExpirationDates: employee.licenseExpirationDates || '',
    medicalFitnessClearanceFlag: asBoolean(employee.medicalFitnessClearanceFlag),
    previousBidAwardDate: employee.previousBidAwardDate || null,
    topOfRateIndicator: asBoolean(employee.topOfRateIndicator),
    topOfRateDate: employee.topOfRateDate || null,
    tieBreakCode: employee.tieBreakCode || '',
    unionCode: employee.union_code || '',
    bidUnitCode: employee.bidUnit_code || '',
    aRights: asBoolean(employee.aRights)
  };

  payload.snapshotJson = safeJson({
    snapshotVersion: 'DB-026',
    runId,
    capturedAt: timestamp,
    employee,
    posting,
    position: position || null,
    bidContext: {
      ID: bid.ID,
      bidEventId: bid.bidEventId,
      postingId: posting.postingId,
      postingKey: posting.ID,
      positionResolution,
      evaluationScenario: evaluationScenario || '',
      aRightsClaimed: asBoolean(bid.aRights)
    }
  });
  return payload;
};

/**
 * Builds the immutable PostingPositionSnapshots payload (the VACANT position
 * being bid on) for one posting close. Description lookups (job code, location,
 * HQ, union, manager, incumbent names) are pre-resolved and passed in via
 * `lookups` so this builder performs no DB reads.
 */
const buildPositionSnapshotPayload = ({ posting, position, run, timestamp, lookups = {} }) => {
  const p = position || {};
  const snapshotJson = safeJson({
    schemaVersion: 'POS-001',
    capturedAt: timestamp,
    posting,
    position: position || null,
    lookups
  });
  return {
    ID: cds.utils.uuid(),
    posting_ID: posting.ID,
    run_ID: run.ID,
    position_positionId: p.positionId || null,
    postingId: posting.postingId || '',
    positionId: p.positionId || '',
    snapshotAt: timestamp,
    snapshotSchemaVersion: 'POS-001',

    // Vacant position
    positionTitle: p.positionTitle || '',
    postingDescription: p.postingDescription || '',
    desiredQualifications: p.desiredQualifications || '',
    positionStatus: p.status || '',
    effectiveStartDate: p.effectiveStartDate || null,
    targetFillDate: p.targetFillDate || null,
    jobCode: p.jobCode_code || '',
    jobCodeDescription: lookups.jobCodeDescription || '',
    jobLevel: p.jobLevel_code || '',
    jobFamily: p.jobFamily || '',
    jobSubFamily: p.jobSubFamily || '',
    payScaleArea: p.payScaleArea || '',
    payScaleType: p.payScaleType || '',
    payScaleGroup: p.payScaleGroup || '',
    payScaleLevel: p.payScaleLevel || '',
    hourlyRateMin: p.hourlyRateMin != null ? p.hourlyRateMin : null,
    hourlyRateMax: p.hourlyRateMax != null ? p.hourlyRateMax : null,
    company: p.company || '',
    businessUnit: p.businessUnit || '',
    division: p.division || '',
    department: p.department || '',
    costCenter: p.costCenter || '',
    region: p.region || '',
    locationCode: p.location_code || '',
    locationDescription: lookups.locationDescription || '',
    headquarterCode: p.headquarter_code || '',
    headquarterDescription: lookups.headquarterDescription || '',
    promoDemoArea: p.promoDemoArea || '',
    unionCode: p.union_code || '',
    unionDescription: lookups.unionDescription || '',
    workSchedule: p.workSchedule || '',
    regularTemporary: p.regularTemporary || '',
    fullTimePartTime: p.fullTimePartTime || '',
    employmentType: p.employmentType || '',
    employeeClass: p.employeeClass || '',
    gasPoolDrugTest: asBoolean(p.gasPoolDrugTest),
    frClothing: asBoolean(p.frClothing),
    fieldFacing: asBoolean(p.fieldFacing),
    transmissionLine: asBoolean(p.transmissionLine),
    classALicense: asBoolean(p.classALicense),
    nerc: asBoolean(p.nerc),
    faa: asBoolean(p.faa),
    careerStage: p.careerStage || '',
    managerEmployeeId: p.manager_employeeId || '',
    managerName: lookups.managerName || '',
    incumbentEmployeeId: p.incumbent_employeeId || '',
    incumbentName: lookups.incumbentName || '',

    // Posting context
    postingBeginDate: posting.beginDate || null,
    postingEndDate: posting.endDate || null,
    postingOpenDateTime: posting.postingOpenDateTime || null,
    postingCloseDateTime: posting.postingCloseDateTime || null,
    postingJobCode: posting.jobCode_code || '',
    postingLaborAgreementDept: posting.laborAgreementDept || '',
    postingQualificationsSummary: posting.qualificationsSummary || '',
    priorityScenario: posting.priorityScenario || '',

    snapshotJson
  };
};

/**
 * Resolves the vacant Position for a posting plus the display-name lookups
 * needed for the position snapshot. Position <-> Requisition is 1:1, so the
 * vacant position is the primary requisition's primary position.
 */
const resolveVacantPositionForSnapshot = async (db, posting) => {
  const requisition = await resolvePrimaryRequisition(db, posting);
  const positionId = requisition && requisition.primaryPosition_positionId;
  const position = positionId
    ? await one(db.read(db.entities.Positions).where({ positionId, isDeleted: false }))
    : null;
  if (!position) return { position: null, lookups: {} };

  const [jobCodeRow, locationRow, hqRow, unionRow, managerRow, incumbentRow] = await Promise.all([
    position.jobCode_code ? one(db.read(db.entities.JobCodes).where({ code: position.jobCode_code })) : null,
    position.location_code ? one(db.read(db.entities.Locations).where({ code: position.location_code })) : null,
    position.headquarter_code ? one(db.read(db.entities.Locations).where({ code: position.headquarter_code })) : null,
    position.union_code ? one(db.read(db.entities.Unions).where({ code: position.union_code })) : null,
    position.manager_employeeId ? one(db.read(db.entities.Employees).where({ employeeId: position.manager_employeeId })) : null,
    position.incumbent_employeeId ? one(db.read(db.entities.Employees).where({ employeeId: position.incumbent_employeeId })) : null
  ]);

  const nameOf = (row) => row ? [row.legalFirstName, row.legalLastName].filter(Boolean).join(' ').trim() : '';
  return {
    position,
    lookups: {
      jobCodeDescription: jobCodeRow && jobCodeRow.description || '',
      locationDescription: locationRow && locationRow.description || '',
      headquarterDescription: hqRow && hqRow.description || '',
      unionDescription: unionRow && unionRow.description || '',
      managerName: nameOf(managerRow),
      incumbentName: nameOf(incumbentRow)
    }
  };
};

const validateConfiguration = (ruleSet, rules) => {
  if (!ruleSet || ruleSet.isActive === false) {
    throw Object.assign(new Error('No active rule set is configured for this scenario.'), { statusCode: 409 });
  }
  if (!rules || rules.length === 0) {
    throw Object.assign(new Error(`Rule set ${ruleSet.scenario} has no active priority rules effective on the Posting close date.`), { statusCode: 409 });
  }
  const invalidRules = rules.filter((rule) => {
    const source = upper(rule.prioritySource || 'FIXED');
    return source === 'FIXED' && !isPriorityCode(rule.priorityCode);
  });
  if (invalidRules.length > 0) {
    throw Object.assign(new Error(
      `Active fixed-priority rules contain an invalid or blank 1-to-3-character code: ${invalidRules.map((r) => r.sequence).join(', ')}.`
    ), { statusCode: 409 });
  }
};

const loadUnionSupport = async (db) => {
  const unionRows = await db.read(db.entities.Unions);
  const unionDescriptions = Object.fromEntries((unionRows || []).map((row) => [
    upper(row.code),
    row.description || row.code || ''
  ]));
  return {
    unionRows,
    classificationValue(code) {
      const normalizedCode = upper(code);
      return [normalizedCode, unionDescriptions[normalizedCode] || ''].filter(Boolean).join(' ');
    }
  };
};

const parseRuleArchiveSnapshot = (archiveRow) => {
  if (!archiveRow) {
    throw Object.assign(new Error('The selected Union Rule archive was not found.'), { statusCode: 404 });
  }
  try {
    const snapshotJson = String(archiveRow.snapshotJson || '{}');
    if (archiveRow.snapshotSha256) {
      const actualHash = crypto.createHash('sha256').update(snapshotJson).digest('hex');
      if (actualHash !== archiveRow.snapshotSha256) {
        throw new Error('Archive checksum validation failed.');
      }
    }
    const snapshot = JSON.parse(snapshotJson);
    if (!snapshot.ruleSetsByScenario || !snapshot.rulesByScenario) {
      throw new Error('Archive snapshot is incomplete.');
    }
    return snapshot;
  } catch (error) {
    throw Object.assign(new Error(`The selected Union Rule archive is invalid: ${error.message}`), { statusCode: 409 });
  }
};

const loadPostingConfiguration = async ({ db, posting, requestedScenario, invocationTimestamp, unionSupport, ruleArchiveKey }) => {
  if (stringValue(requestedScenario)) {
    console.warn(`[PriorityProcessingService] Ignoring explicit scenario override '${requestedScenario}'. Scenario is derived from Position/Bid Code business data.`);
  }
  const primaryRequisition = await resolvePrimaryRequisition(db, posting);
  const fallbackPositionId = primaryRequisition && primaryRequisition.primaryPosition_positionId || '';
  const fallbackPosition = fallbackPositionId
    ? await one(db.read(db.entities.Positions).where({ positionId: fallbackPositionId, isDeleted: false }))
    : null;
  if (!fallbackPosition) {
    throw Object.assign(new Error(`A primary Position could not be resolved for Posting ${posting.postingId || posting.ID}.`), { statusCode: 409 });
  }

  const bidCodeFullPartTimeCd = await readBidCodeFullPartTimeCd(db, primaryRequisition && primaryRequisition.bidCode);
  const scenarioDerivation = resolvePostingScenarioDetails({
    posting,
    position: {
      ...(fallbackPosition || {}),
      union_code: unionSupport.classificationValue(fallbackPosition && fallbackPosition.union_code)
    },
    bidCodeFullPartTimeCd
  });
  const scenario = scenarioDerivation.scenario;
  const configurationDate = posting.postingCloseDateTime || posting.endDate || invocationTimestamp;
  const requiredScenarios = [scenario];
  const ruleSetsByScenario = {};
  const rulesByScenario = {};
  let ruleArchive = null;
  let archiveSnapshot = null;

  if (ruleArchiveKey) {
    ruleArchive = await one(db.read(db.entities.BidPriorityRuleArchives).where({ ID: ruleArchiveKey }));
    archiveSnapshot = parseRuleArchiveSnapshot(ruleArchive);
  }

  for (const configuredScenario of requiredScenarios) {
    let configuredRuleSet;
    let configuredRules;
    if (archiveSnapshot) {
      configuredRuleSet = archiveSnapshot.ruleSetsByScenario[configuredScenario] || null;
      configuredRules = (archiveSnapshot.rulesByScenario[configuredScenario] || [])
        .filter((rule) => rule.isActive !== false)
        .filter((rule) => isEffectiveOn(rule, configurationDate))
        .sort((left, right) => Number(left.sequence || 0) - Number(right.sequence || 0));
    } else {
      configuredRuleSet = await one(
        db.read(db.entities.BidPriorityRuleSets)
          .where({ scenario: configuredScenario, isActive: true })
      );
      configuredRules = (await db.read(db.entities.BidPriorityRules)
        .where({ ruleSet_scenario: configuredScenario, isActive: true })
        .orderBy('sequence asc'))
        .filter((rule) => isEffectiveOn(rule, configurationDate));
    }
    if (configuredRuleSet && !isEffectiveOn(configuredRuleSet, configurationDate)) {
      throw Object.assign(new Error(
        `Rule set ${configuredScenario} is not effective on ${String(configurationDate).slice(0, 10)}.`
      ), { statusCode: 409 });
    }
    validateConfiguration(configuredRuleSet, configuredRules);
    ruleSetsByScenario[configuredScenario] = configuredRuleSet;
    rulesByScenario[configuredScenario] = configuredRules;
  }
  const [lopRows, headquarterRows, serviceRepresentativeRows] = await Promise.all([
    db.read(db.entities.JobLOPs).where({ isActive: true }),
    db.read(db.entities.HeadquarterBidRights).where({ isActive: true }),
    db.read(db.entities.ServiceRepresentativeJobCodes).where({ isActive: true })
  ]);
  return {
    fallbackPosition,
    primaryRequisition,
    bidCodeFullPartTimeCd,
    scenario,
    scenarioDerivation,
    configurationDate,
    requiredScenarios,
    ruleSetsByScenario,
    rulesByScenario,
    ruleArchive,
    lopRows,
    headquarterRows,
    serviceRepresentativeRows
  };
};

const loadProcessableBids = async (db, posting) => {
  const allBidRows = await db.read(db.entities.BidSubmissions)
    .where({ posting_ID: posting.ID, isDeleted: false });
  const closeValue = posting.postingCloseDateTime || (posting.endDate ? `${posting.endDate}T23:59:59Z` : '');
  const closeTime = closeValue ? new Date(closeValue) : null;
  return (allBidRows || []).filter((bid) => {
    if (!PROCESSABLE_DISPOSITIONS.has(bid.disposition)) return false;
    if (!closeTime || Number.isNaN(closeTime.getTime()) || !bid.submissionDateTime) return true;
    const submitted = new Date(bid.submissionDateTime);
    return Number.isNaN(submitted.getTime()) || submitted <= closeTime;
  });
};

const validateRealRunEligibility = async ({ db, posting, forceReprocess, correlationId }) => {
  if (correlationId) {
    const priorByCorrelation = await one(
      db.read(db.entities.BidPriorityRuns)
        .where({ posting_ID: posting.ID, correlationId })
    );
    if (priorByCorrelation) {
      return toResult(priorByCorrelation, {
        idempotentReplay: true,
        message: priorByCorrelation.message || 'Existing run returned for the supplied correlationId.'
      });
    }
  }

  const postingRuns = await db.read(db.entities.BidPriorityRuns).where({ posting_ID: posting.ID });
  const activeRun = (postingRuns || []).find((candidate) => ACTIVE_RUN_STATUSES.has(candidate.status));
  if (activeRun) {
    throw Object.assign(new Error(
      `Priority run ${activeRun.runId} is already ${activeRun.status} for Posting ${posting.postingId}.`
    ), { statusCode: 409 });
  }
  if (!forceReprocess && posting.priorityProcessedAt) {
    const previousCompleted = (postingRuns || [])
      .filter((candidate) => COMPLETED_RUN_STATUSES.has(candidate.status))
      .sort((left, right) => String(right.completedAt || '').localeCompare(String(left.completedAt || '')))[0];
    if (previousCompleted) {
      return toResult(previousCompleted, {
        idempotentReplay: true,
        message: `Posting ${posting.postingId} was already processed. Supply forceReprocess=true only for an approved rerun.`
      });
    }
  }
  return null;
};

const loadPriorityAuditConfiguration = async (db) => {
  const { ApplicantActions, ApplicantActionReasons } = db.entities;
  const [action, reason] = await Promise.all([
    ApplicantActions
      ? one(db.read(ApplicantActions).where({ ActionType: 98 }))
      : Promise.resolve(null),
    ApplicantActionReasons
      ? one(db.read(ApplicantActionReasons).where({ ActionType: 98, ActionRsn: 'NA' }))
      : Promise.resolve(null)
  ]);
  return {
    actionId: action && action.ID || null,
    reasonId: reason && reason.ID || null
  };
};

const writePriorityActionLog = async ({ db, bid, actor, evaluationTimestamp, evaluation, matchedRule,
  bidScenario, runId, audit }) => {
  const { BidActions } = db.entities;
  if (!BidActions) return;
  const auditConfig = audit || {};
  const priorityText = evaluation.assignedPriority
    ? `Priority ${evaluation.assignedPriority} assigned`
    : `No priority match`;
  const ruleText = matchedRule
    ? ` by rule ${Number(matchedRule.sequence || 0)}${matchedRule.description ? ` (${matchedRule.description})` : ''}`
    : '';
  const notes = `${priorityText}${ruleText}; scenario ${bidScenario}; run ${runId}.`.slice(0, 256);
  await db.create(BidActions).entries({
    ID: cds.utils.uuid(),
    bid_ID: bid.ID,
    effectiveDate: String(evaluationTimestamp).slice(0, 10),
    action_ID: auditConfig.actionId || null,
    reason_ID: auditConfig.reasonId || null,
    disposition: bid.disposition || 'Submitted',
    notes,
    actedBy: actor || 'external-scheduler',
    changeDateTime: evaluationTimestamp
  });
};

const processOnePosting = async ({ db, req, posting, requestedScenario, correlationId, forceReprocess,
  simulationMode, asOf, alreadyClosed = false, unionSupport, ruleArchiveKey }) => {
  const invocationTimestamp = asOf.toISOString();
  if (posting.status === 'Cancelled') {
    throw Object.assign(new Error(`Posting ${posting.postingId} is Cancelled and cannot be processed.`), { statusCode: 409 });
  }
  if (!['Active', 'Closed'].includes(posting.status)) {
    throw Object.assign(new Error(
      `Posting ${posting.postingId} must be Active/expired or Closed before priority processing.`
    ), { statusCode: 409 });
  }
  if (!isPostingClosedOrExpired(posting, asOf)) {
    throw Object.assign(new Error(
      `Posting ${posting.postingId} is still open. Priority processing begins only after its close date/time.`
    ), { statusCode: 409 });
  }

  if (!simulationMode) {
    const replay = await validateRealRunEligibility({ db, posting, forceReprocess, correlationId });
    if (replay) return replay;
  }

  const configuration = await loadPostingConfiguration({
    db,
    posting,
    requestedScenario,
    invocationTimestamp,
    unionSupport,
    ruleArchiveKey
  });
  const bids = await loadProcessableBids(db, posting);
  const runId = makeRunId(simulationMode ? 'SIM' : 'BPR');
  const runKey = simulationMode ? null : cds.utils.uuid();
  const requestedAt = invocationTimestamp;
  const effectiveCorrelationId = correlationId || `${simulationMode ? 'SIM' : 'AUTO'}-${posting.postingId}-${runId}`.slice(0, 120);

  if (!simulationMode && posting.status === 'Active' && !alreadyClosed) {
    await db.update(db.entities.Postings).set({
      status: 'Closed',
      statusDate: requestedAt
    }).where({ ID: posting.ID });
    posting.status = 'Closed';
  }

  // When a Posting closes, refresh Positive Discipline for all bidders in one
  // CPI call and push the results into EmployeeActivePD. Non-blocking: PD is
  // supplementary bidder context and must not fail priority processing.
  if (!simulationMode) {
    try {
      const bidderEmployeeIds = bids.map((bid) => bid.employee_employeeId).filter(Boolean);
      const postingDate = (posting.postingCloseDateTime || posting.endDate || invocationTimestamp || '').slice(0, 10);
      await syncPositiveDisciplineForEmployees(db, bidderEmployeeIds, postingDate);
    } catch (pdError) {
      cds.log('CPI').warn('Positive Discipline sync failed during posting close:', pdError.message);
    }
  }

  let run = {
    ID: runKey,
    runId,
    posting_ID: posting.ID,
    postingId: posting.postingId,
    scenario: configuration.scenario,
    status: simulationMode ? 'Simulated' : 'Running',
    correlationId: effectiveCorrelationId,
    requestedBy: req.user && req.user.id || 'external-scheduler',
    requestedAt,
    startedAt: requestedAt,
    forceReprocess,
    configurationVersion: configuration.ruleArchive
      ? `ARCHIVE:${configuration.ruleArchive.ID}`.slice(0, 40)
      : configuration.requiredScenarios
        .map((key) => `${key}:${configuration.ruleSetsByScenario[key].version || ''}`).join('|'),
    configurationJson: safeJson(buildRunConfigurationAudit({
      configuration,
      unionSupport,
      capturedAt: requestedAt,
      simulationMode
    })),
    totalBids: bids.length,
    processedBids: 0,
    matchedBids: 0,
    unmatchedBids: 0,
    errorBids: 0,
    message: `${simulationMode ? 'Simulation' : 'Priority processing'} started for ${bids.length} bid(s).` +
      (configuration.ruleArchive ? ` Using archive ${configuration.ruleArchive.archiveLabel}.` : '')
  };

  if (!simulationMode) {
    await db.create(db.entities.BidPriorityRuns).entries(run);

    // ─── Position Snapshot (once per posting close) ──────────────────────────
    // Atomic with the Run: capture the VACANT position being bid on before the
    // per-bid loop. Immutable audit record used for display/reporting. This is
    // separate from EmployeeSnapshots (each bidder's own state).
    if (db.entities.PostingPositionSnapshots) {
      const vacant = await resolveVacantPositionForSnapshot(db, posting);
      const positionSnapshot = buildPositionSnapshotPayload({
        posting,
        position: vacant.position,
        run: { ID: runKey, runId },
        timestamp: requestedAt,
        lookups: vacant.lookups
      });
      await db.create(db.entities.PostingPositionSnapshots).entries(positionSnapshot);
    }
  }

  const priorityAudit = simulationMode ? null : await loadPriorityAuditConfiguration(db);
  const counts = { processed: 0, matched: 0, unmatched: 0, errors: 0 };
  const scenarioCounts = { IBEW: 0, ESC: 0, TRANSFER: 0 };
  const bidResults = [];

  for (const bid of bids) {
    const evaluationTimestamp = nowIso();
    const snapshotId = cds.utils.uuid();
    const evaluationId = cds.utils.uuid();
    let snapshotPayload = null;
    let bidScenario = '';
    try {
      if (!bid.employee_employeeId) {
        throw new Error(`Bid ${bid.bidEventId || bid.ID} has no employee reference.`);
      }
      const employee = await one(
        db.read(db.entities.Employees)
          .where({ employeeId: bid.employee_employeeId, isDeleted: false })
      );
      if (!employee) {
        throw new Error(`Employee ${bid.employee_employeeId} was not found for Bid ${bid.bidEventId || bid.ID}.`);
      }

      const resolvedPosition = await resolvePrimaryPositionId(db, posting, bid);
      const position = resolvedPosition.positionId
        ? await one(db.read(db.entities.Positions).where({ positionId: resolvedPosition.positionId, isDeleted: false }))
        : null;
      if (!position) {
        throw new Error(`A Position could not be resolved for Bid ${bid.bidEventId || bid.ID}.`);
      }

      // The Union Rules scenario is Posting-governed. Employee Union no longer
      // changes a Bid to TRANSFER; all Bids use the scenario derived from the
      // primary Position Career Stage / Bid Code / Position Union decision tree.
      bidScenario = configuration.scenario;
      const bidRules = configuration.rulesByScenario[bidScenario];
      validateConfiguration(configuration.ruleSetsByScenario[bidScenario], bidRules);
      scenarioCounts[bidScenario] += 1;

      snapshotPayload = buildSnapshotPayload({
        runId,
        snapshotId,
        runKey,
        bid,
        posting,
        position,
        positionResolution: resolvedPosition.resolution,
        employee,
        evaluationScenario: bidScenario,
        timestamp: evaluationTimestamp
      });

      if (!simulationMode) {
        // Snapshot is intentionally persisted before any rule is evaluated or Bid is updated.
        await db.create(db.entities.EmployeeSnapshots).entries(snapshotPayload);
      }

      const evaluation = evaluateBid({
        rules: bidRules,
        snapshot: snapshotPayload,
        position,
        posting,
        bid,
        lopRows: configuration.lopRows,
        headquarterRows: configuration.headquarterRows,
        serviceRepresentativeRows: configuration.serviceRepresentativeRows,
        // Reference-table checks are effective-dated as of the processing or simulation date,
        // not the historical Posting close date.
        evaluationDate: invocationTimestamp
      });
      const matchedRule = evaluation.matchedRule;

      if (!simulationMode) {
        await db.update(db.entities.BidSubmissions).set({
          bidPriority: evaluation.assignedPriority || null,
          priorityAssignedAt: evaluation.assignedPriority ? evaluationTimestamp : null,
          priorityRun_ID: runKey,
          priorityRule_ID: matchedRule && matchedRule.ID || null,
          priorityScenario: bidScenario,
          priorityStatus: evaluation.status
        }).where({ ID: bid.ID });

        await db.create(db.entities.BidPriorityEvaluations).entries({
          ID: evaluationId,
          run_ID: runKey,
          bid_ID: bid.ID,
          snapshot_ID: snapshotId,
          matchedRule_ID: matchedRule && matchedRule.ID || null,
          scenario: bidScenario,
          status: evaluation.status,
          assignedPriority: evaluation.assignedPriority || null,
          matchedRuleSequence: matchedRule ? Number(matchedRule.sequence || 0) : null,
          matchedRuleDescription: matchedRule && matchedRule.description || '',
          evaluatedAt: evaluationTimestamp,
          traceJson: safeJson({
            engineVersion: 'UI-110-DB-039',
            scenario: bidScenario,
            basePostingScenario: configuration.scenario,
            scenarioDerivation: configuration.scenarioDerivation,
            context: evaluation.context,
            rules: evaluation.trace
          }),
          errorMessage: null
        });

        try {
          await writePriorityActionLog({
            db,
            bid,
            actor: req.user && req.user.id || 'external-scheduler',
            evaluationTimestamp,
            evaluation,
            matchedRule,
            bidScenario,
            runId,
            audit: priorityAudit
          });
        } catch (auditError) {
          console.error('[PriorityProcessingService] Could not persist priority Action History:', auditError);
        }
      }

      counts.processed += 1;
      if (evaluation.status === 'Matched') counts.matched += 1;
      else counts.unmatched += 1;
      bidResults.push({
        bidId: bid.bidEventId || bid.ID,
        employeeId: employee.employeeId,
        scenario: bidScenario,
        aRightsClaimed: asBoolean(bid.aRights),
        employeeStatus: employee.employeeStatus || '',
        employeeUnion: employee.union_code || '',
        employeeFullTimePartTime: employee.employmentType || '',
        employeeHourlySalaried: employee.employeeClass || employee.payScaleType || '',
        employeePersonnelSubArea: employee.promoDemoArea || '',
        status: evaluation.status,
        priority: evaluation.assignedPriority || '',
        matchedRuleSequence: matchedRule ? Number(matchedRule.sequence || 0) : null,
        matchedRuleDescription: matchedRule && matchedRule.description || ''
      });
    } catch (bidError) {
      counts.processed += 1;
      counts.errors += 1;
      bidResults.push({
        bidId: bid.bidEventId || bid.ID,
        employeeId: bid.employee_employeeId || '',
        scenario: bidScenario || '',
        status: 'Error',
        priority: '',
        error: String(bidError.message || bidError)
      });
      if (!simulationMode) {
        try {
          await db.create(db.entities.BidPriorityEvaluations).entries({
            ID: evaluationId,
            run_ID: runKey,
            bid_ID: bid.ID,
            snapshot_ID: snapshotPayload && snapshotPayload.ID || null,
            matchedRule_ID: null,
            scenario: bidScenario || null,
            status: 'Error',
            assignedPriority: null,
            evaluatedAt: evaluationTimestamp,
            traceJson: safeJson({ error: bidError.message }),
            errorMessage: String(bidError.message || bidError).slice(0, 1000)
          });
          await db.update(db.entities.BidSubmissions).set({
            bidPriority: null,
            priorityAssignedAt: null,
            priorityRun_ID: runKey,
            priorityRule_ID: null,
            priorityScenario: bidScenario || null,
            priorityStatus: 'Error'
          }).where({ ID: bid.ID });
        } catch (auditError) {
          console.error('[PriorityProcessingService] Could not persist bid error audit:', auditError);
        }
      }
      console.error(`[PriorityProcessingService] Bid ${bid.bidEventId || bid.ID} failed:`, bidError);
    }
  }

  if (!simulationMode) {
    // Persist a stable 1..N business sequence after all Bid priorities have
    // been evaluated. The ordering is Priority Code, then Tie-Break Code.
    await resequencePostingBids(db, posting.ID);
  }

  const completedAt = nowIso();
  const finalStatus = simulationMode
    ? (counts.errors > 0 ? 'SimulatedWithErrors' : 'Simulated')
    : (counts.errors > 0 ? 'CompletedWithErrors' : 'Completed');
  const distribution = Object.entries(scenarioCounts)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => `${key} ${count}`)
    .join(', ');
  const message = `${simulationMode ? 'Simulated' : 'Processed'} ${counts.processed} bid(s): ` +
    `${counts.matched} matched, ${counts.unmatched} unmatched, ${counts.errors} error(s).` +
    (distribution ? ` Scenario distribution: ${distribution}.` : '') +
    (simulationMode ? ' No database records were created or updated.' : '') +
    (configuration.ruleArchive ? ` Rule archive: ${configuration.ruleArchive.archiveLabel}.` : '');

  if (!simulationMode) {
    await db.update(db.entities.BidPriorityRuns).set({
      status: finalStatus,
      completedAt,
      processedBids: counts.processed,
      matchedBids: counts.matched,
      unmatchedBids: counts.unmatched,
      errorBids: counts.errors,
      message
    }).where({ ID: runKey });
    await db.update(db.entities.Postings).set({
      priorityScenario: configuration.scenario,
      priorityProcessedAt: completedAt
    }).where({ ID: posting.ID });
  }

  run = {
    ...run,
    status: finalStatus,
    completedAt,
    processedBids: counts.processed,
    matchedBids: counts.matched,
    unmatchedBids: counts.unmatched,
    errorBids: counts.errors,
    message
  };
  const postingSummary = {
    postingId: posting.postingId,
    scenario: configuration.scenario,
    status: finalStatus,
    totalBids: bids.length,
    processedBids: counts.processed,
    matchedBids: counts.matched,
    unmatchedBids: counts.unmatched,
    errorBids: counts.errors,
    message,
    ruleSource: configuration.ruleArchive ? 'Archive' : 'Active',
    ruleArchiveKey: configuration.ruleArchive && configuration.ruleArchive.ID || '',
    ruleArchiveLabel: configuration.ruleArchive && configuration.ruleArchive.archiveLabel || 'Active rules (current)',
    bids: bidResults
  };
  return toResult(run, {
    simulationMode,
    detailsJson: safeJson([postingSummary])
  });
};

module.exports = cds.service.impl(async function() {
  const db = await getDb();
  const { Runs, Evaluations, Snapshots } = this.entities;

  this.on('READ', [Runs, Evaluations, Snapshots], async (req) => db.run(req.query));

  this.on('getPostingPriorityStatus', async (req) => {
    try {
      const posting = await resolvePosting(db, req.data.postingKey, req.data.postingId);
      if (!posting) return req.error(404, 'Posting not found.');
      const run = await one(
        db.read(db.entities.BidPriorityRuns)
          .where({ posting_ID: posting.ID })
          .orderBy('requestedAt desc')
      );
      if (!run) {
        return {
          success: true,
          postingId: posting.postingId,
          scenario: posting.priorityScenario || '',
          status: 'NotProcessed',
          message: 'No priority-processing run exists for this Posting.',
          totalBids: 0,
          processedBids: 0,
          matchedBids: 0,
          unmatchedBids: 0,
          errorBids: 0,
          idempotentReplay: false,
          simulationMode: false,
          detailsJson: ''
        };
      }
      return toResult(run);
    } catch (error) {
      return req.error(error.statusCode || 500, error.message);
    }
  });

  this.on('processPostingPriorities', async (req) => {
    let result = null;
    try {
      const posting = await resolvePosting(db, req.data.postingKey, req.data.postingId);
      if (!posting) return req.error(404, 'Posting not found.');
      const simulationMode = asBoolean(req.data.simulationMode);
      const ruleArchiveKey = stringValue(req.data.ruleArchiveKey);
      if (ruleArchiveKey && !simulationMode) {
        return req.error(400, 'Archived Union Rules may only be selected for a simulation run.');
      }
      result = await processOnePosting({
        db,
        req,
        posting,
        requestedScenario: req.data.scenario,
        correlationId: stringValue(req.data.correlationId).slice(0, 120),
        forceReprocess: asBoolean(req.data.forceReprocess),
        simulationMode,
        ruleArchiveKey,
        asOf: new Date(),
        unionSupport: await loadUnionSupport(db)
      });
      return result;
    } catch (error) {
      const statusCode = Number(error.statusCode || error.status || 500);
      if (statusCode >= 500) console.error('[PriorityProcessingService] Processing failure:', error);
      return req.error(statusCode, error.message || 'Priority processing failed.');
    }
  });

  this.on('processExpiredPostingPriorities', async (req) => {
    try {
      const asOf = normalizedAsOf(req.data.asOf);
      const simulationMode = asBoolean(req.data.simulationMode);
      const ruleArchiveKey = stringValue(req.data.ruleArchiveKey);
      if (ruleArchiveKey && !simulationMode) {
        return req.error(400, 'Archived Union Rules may only be selected for a simulation run.');
      }
      const requestedMaximum = Number(req.data.maxPostings || 500);
      const maxPostings = Number.isInteger(requestedMaximum)
        ? Math.max(1, Math.min(requestedMaximum, 1000))
        : 500;
      const prefix = stringValue(req.data.correlationIdPrefix || `BATCH-${asOf.toISOString()}`).slice(0, 80);
      const activePostings = await db.read(db.entities.Postings).where({ status: 'Active', isDeleted: false });
      const eligible = (activePostings || [])
        .filter((posting) => isPostingClosedOrExpired(posting, asOf))
        .sort((left, right) => String(left.postingCloseDateTime || left.endDate || '')
          .localeCompare(String(right.postingCloseDateTime || right.endDate || '')))
        .slice(0, maxPostings);

      if (eligible.length === 0) {
        return {
          success: true,
          simulationMode,
          status: simulationMode ? 'Simulated' : 'Completed',
          message: 'No expired Active Postings were found.',
          postingsFound: 0,
          postingsProcessed: 0,
          postingsClosed: 0,
          errorPostings: 0,
          totalBids: 0,
          matchedBids: 0,
          unmatchedBids: 0,
          errorBids: 0,
          detailsJson: '[]'
        };
      }

      // Required order of operations: close every eligible Posting first, then
      // create Employee snapshots and allocate Bid priorities per Posting.
      if (!simulationMode) {
        for (const posting of eligible) {
          await db.update(db.entities.Postings).set({
            status: 'Closed',
            statusDate: asOf.toISOString()
          }).where({ ID: posting.ID, status: 'Active' });
          posting.status = 'Closed';
        }
      }

      const unionSupport = await loadUnionSupport(db);
      const results = [];
      let errorPostings = 0;
      let totalBids = 0;
      let matchedBids = 0;
      let unmatchedBids = 0;
      let errorBids = 0;
      for (const posting of eligible) {
        try {
          const postingResult = await processOnePosting({
            db,
            req,
            posting,
            requestedScenario: '',
            correlationId: `${prefix}-${posting.postingId}`.slice(0, 120),
            forceReprocess: false,
            simulationMode,
            asOf,
            alreadyClosed: !simulationMode,
            unionSupport,
            ruleArchiveKey
          });
          const detail = JSON.parse(postingResult.detailsJson || '[]')[0] || {
            postingId: posting.postingId,
            scenario: postingResult.scenario,
            status: postingResult.status,
            totalBids: postingResult.totalBids,
            matchedBids: postingResult.matchedBids,
            unmatchedBids: postingResult.unmatchedBids,
            errorBids: postingResult.errorBids,
            message: postingResult.message
          };
          results.push(detail);
          totalBids += Number(postingResult.totalBids || 0);
          matchedBids += Number(postingResult.matchedBids || 0);
          unmatchedBids += Number(postingResult.unmatchedBids || 0);
          errorBids += Number(postingResult.errorBids || 0);
        } catch (postingError) {
          errorPostings += 1;
          results.push({
            postingId: posting.postingId,
            scenario: '',
            status: 'Error',
            totalBids: 0,
            matchedBids: 0,
            unmatchedBids: 0,
            errorBids: 1,
            message: String(postingError.message || postingError)
          });
          console.error(`[PriorityProcessingService] Posting ${posting.postingId} failed:`, postingError);
        }
      }

      const status = simulationMode
        ? (errorPostings > 0 ? 'SimulatedWithErrors' : 'Simulated')
        : (errorPostings > 0 ? 'CompletedWithErrors' : 'Completed');
      const message = simulationMode
        ? `Simulation found ${eligible.length} expired Active Posting(s) and evaluated ${totalBids} Bid(s). No database records were updated.`
        : `Closed ${eligible.length} expired Active Posting(s), then processed ${eligible.length - errorPostings} Posting(s) and ${totalBids} Bid(s).`;
      return {
        success: errorPostings === 0,
        simulationMode,
        status,
        message,
        postingsFound: eligible.length,
        postingsProcessed: eligible.length - errorPostings,
        postingsClosed: simulationMode ? 0 : eligible.length,
        errorPostings,
        totalBids,
        matchedBids,
        unmatchedBids,
        errorBids,
        detailsJson: safeJson(results)
      };
    } catch (error) {
      const statusCode = Number(error.statusCode || error.status || 500);
      if (statusCode >= 500) console.error('[PriorityProcessingService] Batch processing failure:', error);
      return req.error(statusCode, error.message || 'Expired Posting priority processing failed.');
    }
  });
});

module.exports._test = {
  buildRunConfigurationAudit,
  buildSnapshotPayload,
  isPostingClosedOrExpired,
  loadProcessableBids,
  makeRunId,
  normalizedAsOf,
  processOnePosting,
  resolvePrimaryPositionId,
  toResult,
  validateConfiguration,
  loadPriorityAuditConfiguration,
  parseRuleArchiveSnapshot,
  writePriorityActionLog
};
