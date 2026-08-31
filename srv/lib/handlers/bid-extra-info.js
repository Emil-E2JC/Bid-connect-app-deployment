'use strict';

const { trimText } = require('../shared/utils');
const { bidDispositionForAward } = require('./bid-action');
const { fetchAssessments } = require('../shared/assessment-service');
const { resolveEmployeeData } = require('../shared/snapshot-resolver');

// ─── Empty Result Template ───────────────────────────────────────────────────

function emptyResult() {
  return {
    bidder: {
      bidEventId: '', legalLastName: '', legalFirstName: '', employeeId: '',
      lanId: '', workEmail: '', personalEmail: '', employmentType: '',
      headquarterDescription: '', locationDescription: '', unionDescription: '',
      department: '', division: '', costCenter: '', currentPositionTitle: '',
      currentPositionId: '', currentJobDescription: '', currentWorkSchedule: '',
      managerName: '', payScaleGroup: '', payScaleLevel: '', careerStage: '',
      tieBreakCode: '', hireDate: '', adjustedServiceDate: '',
      bidARights: false, topOfRateIndicator: false, probationStatus: false,
      currentActionDescription: 'No action recorded',
      currentReasonDescription: 'No reason recorded',
      currentNotes: '', currentBidDisposition: '',
      personnelArea: '', personnelSubArea: ''
    },
    assessments: [],
    eligibility: {
      disciplinaryRestriction: '', restrictionDate: '', recallLayoffStatus: '',
      requiredCertifications: '', licenseExpiration: '', medicalFitnessClearance: '',
      rehireEligibility: '', priorityRanking: '', priorityScenario: '',
      priorityStatus: '', priorityAssignedAt: '', priorityRuleDescription: ''
    },
    activePD: [],
    actionHistory: [],
    awardOffer: {
      exists: false, awardId: '', status: '', awardDispositionStatus: 0,
      awardDispositionDescription: '', bidStatus: '', employeeId: '', positionId: '', positionTitle: '',
      requisitionKey: '', requisitionId: '', requisitionDisplay: '', allocationStatus: '',
      allocatedAt: '', allocatedBy: '', bidAction: '', bidReason: '', reportDate: '', notes: '',
      contractSection: '', contractSectionDescription: '', otherAgreement: '',
      howFilled: '', howFilledDescription: '', event: '', eventReason: '',
      payScaleLevel: '', payRate: null, headquarterCode: '', headquarterDescription: '',
      offerEmailType: 'WORK', offerEmailTo: '', changedAt: '', changedBy: ''
    }
  };
}

// ─── Safe Read (fault-tolerant for optional entities) ────────────────────────

async function safeRead(description, reader) {
  try {
    return await reader();
  } catch (error) {
    console.warn(`[BidExtraInfo] Optional read failed for ${description}: ${error.message}`);
    return [];
  }
}

async function lookup(db, description, entity, where) {
  if (!entity || !where || Object.values(where).some(v => v == null || v === '')) return {};
  const rows = await safeRead(description, () => db.read(entity).where(where).limit(1));
  return rows[0] || {};
}

function formatList(value) {
  return String(value || '').split('|').map(s => s.trim()).filter(Boolean).join(', ');
}

// ─── Handler Factory ─────────────────────────────────────────────────────────

function onGetBidExtraInfo(db) {
  return async (req) => {
    const { bidId } = req.data;
    if (!bidId) return req.error(400, 'Bid ID is required.');

    try {
      const {
        BidSubmissions, Employees, EmployeeActivePD,
        BidActions, AwardOffers, AwardDispositions, HowFilledOptions,
        ContractSections, ApplicantActions, ApplicantActionReasons,
        BidPriorityRules, Locations, Headquarters, Unions, Positions, JobCodes, Requisitions
      } = db.entities;

      const bidRows = await db.read(BidSubmissions)
        .columns('ID', 'bidEventId', 'employee_employeeId', 'position_positionId', 'posting_ID', 'disposition', 'aRights', 'tieBreakCode', 'lastAction_ID', 'lastActionReason_ID', 'bidPriority', 'priorityScenario', 'priorityStatus', 'priorityAssignedAt', 'priorityRule_ID', 'resumeFileName')
        .where({ ID: bidId, isDeleted: false }).limit(1);
      const bid = bidRows[0];
      if (!bid) return req.error(404, `No Bid was found for ID ${bidId}.`);

      const result = emptyResult();
      result.bidder.bidEventId = bid.bidEventId || '';
      result.bidder.bidARights = Boolean(bid.aRights);
      result.bidder.tieBreakCode = bid.tieBreakCode || '';
      result.bidder.currentBidDisposition = bid.disposition || '';

      const employeeId = bid.employee_employeeId;

      // Snapshot-first: for a closed posting, the bidder's employment state is
      // read from EmployeeSnapshots (frozen at close). Falls back to live
      // Employees when no snapshot exists (active posting, legacy/pending run).
      // Only the bidder/employee block is snapshot-driven; assessments, active
      // PD, action history and award offer remain live below.
      const { Postings } = db.entities;
      const postingRows = bid.posting_ID && Postings
        ? await safeRead('Posting', () => db.read(Postings).columns('ID', 'status', 'postingCloseDateTime').where({ ID: bid.posting_ID }).limit(1))
        : [];
      const postingForResolve = postingRows[0] || {};

      const [employeeResolved, assessmentRows, activePdRows, actionHistoryRows, actionMasterRows, reasonMasterRows, awardRows] = await Promise.all([
        employeeId
          ? safeRead('Employee', () => resolveEmployeeData(db, bid, postingForResolve))
          : Promise.resolve(null),
        employeeId
          ? (async () => {
              // Resolve posting jobCode for assessment lookup
              const { Postings } = db.entities;
              let postingJobCode = '';
              if (bid.posting_ID && Postings) {
                const postingRows = await safeRead('Posting', () => db.read(Postings).columns('jobCode_code').where({ ID: bid.posting_ID }).limit(1));
                postingJobCode = (postingRows[0] && postingRows[0].jobCode_code) || '';
              }
              return fetchAssessments(employeeId, postingJobCode);
            })()
          : Promise.resolve({ requiredTypes: [], results: [] }),
        employeeId && EmployeeActivePD
          ? safeRead('EmployeeActivePD', () => db.read(EmployeeActivePD).columns('pdCode', 'description', 'startDate', 'endDate', 'status', 'recordTracking', 'category', 'level', 'subcategory', 'functionalArea', 'createdByLanId').where({ employee_employeeId: employeeId, status: 'Active', isDeleted: false }).orderBy('startDate desc'))
          : Promise.resolve([]),
        safeRead('BidActions', () => db.read(BidActions).columns('effectiveDate', 'action_ID', 'reason_ID', 'disposition', 'notes', 'actedBy', 'changeDateTime').where({ bid_ID: bidId }).orderBy('changeDateTime desc')),
        safeRead('ApplicantActions', () => db.read(ApplicantActions)),
        safeRead('ApplicantActionReasons', () => db.read(ApplicantActionReasons)),
        AwardOffers
          ? safeRead('AwardOffers', () => db.read(AwardOffers).columns('ID', 'awardId', 'employee_employeeId', 'position_positionId', 'requisition_ID', 'status', 'awardDispositionStatus', 'bidAction', 'bidReason', 'reportDate', 'notes', 'contractSection', 'otherAgreement', 'howFilled', 'event', 'eventReason', 'payScaleLevel', 'payRate', 'headquarter_code', 'offerEmailType', 'offerEmailTo', 'changeDateTime', 'changedBy', 'allocationStatus', 'allocatedAt', 'allocatedBy', 'allocationReleasedAt', 'allocationReleasedBy', 'allocationReleaseReason', 'modifiedAt', 'modifiedBy').where({ bid_ID: bidId, isDeleted: false }).orderBy('changeDateTime desc').limit(1))
          : Promise.resolve([])
      ]);

      // resolveEmployeeData returns { source, employee, snapshot }; safeRead
      // returns [] on failure. Normalize to the employee object either way.
      const employee = (employeeResolved && employeeResolved.employee) || {};
      const bidderDataSource = (employeeResolved && employeeResolved.source) || 'LIVE';
      if (bidderDataSource !== 'LIVE') {
        console.info(`[BidExtraInfo] Bidder data source for bid ${bidId}: ${bidderDataSource}`);
      }
      const priorityRule = bid.priorityRule_ID && BidPriorityRules
        ? await lookup(db, 'Priority Rule', BidPriorityRules, { ID: bid.priorityRule_ID })
        : {};

      const [headquarter, location, union, position, jobCode, supervisor] = await Promise.all([
        lookup(db, 'Headquarter', Headquarters, { code: employee.headquarter_code }),
        lookup(db, 'Location', Locations, { code: employee.location_code }),
        lookup(db, 'Union', Unions, { code: employee.union_code }),
        lookup(db, 'Position', Positions, { positionId: employee.currentPosition_positionId }),
        lookup(db, 'JobCode', JobCodes, { code: employee.currentJobCode_code }),
        lookup(db, 'Supervisor', Employees, { employeeId: employee.supervisor_employeeId })
      ]);

      const actionById = new Map(actionMasterRows.map(r => [String(r.ID), r]));
      const reasonById = new Map(reasonMasterRows.map(r => [String(r.ID), r]));
      const currentAction = actionById.get(String(bid.lastAction_ID || '')) || {};
      const currentReason = reasonById.get(String(bid.lastActionReason_ID || '')) || {};
      const managerName = [supervisor.legalFirstName, supervisor.legalLastName].filter(Boolean).join(' ').trim();

      result.bidder = {
        ID: bid.ID || bidId,
        bidEventId: bid.bidEventId || '',
        resumeFileName: bid.resumeFileName || '',
        legalLastName: employee.legalLastName || '',
        legalFirstName: employee.legalFirstName || '',
        employeeId: employee.employeeId || employeeId || '',
        lanId: employee.lanId || '',
        workEmail: employee.workEmail || '',
        personalEmail: employee.personalEmail || '',
        employmentType: employee.employmentType || '',
        headquarterDescription: headquarter.description || employee.headquarter_code || '',
        locationDescription: location.description || employee.location_code || '',
        unionDescription: union.description || employee.union_code || '',
        department: employee.department || '',
        division: employee.division || '',
        costCenter: employee.costCenter || '',
        currentPositionTitle: position.positionTitle || '',
        currentPositionId: position.positionId || employee.currentPosition_positionId || '',
        currentJobDescription: jobCode.description || employee.currentJobCode_code || '',
        currentWorkSchedule: employee.currentWorkSchedule || '',
        managerName: managerName || '',
        payScaleGroup: employee.payScaleGroup || '',
        payScaleLevel: employee.payScaleLevel || '',
        careerStage: employee.careerStage || '',
        tieBreakCode: employee.tieBreakCode || bid.tieBreakCode || '',
        hireDate: employee.hireDate || '',
        adjustedServiceDate: employee.adjustedServiceDate || '',
        bidARights: Boolean(bid.aRights),
        topOfRateIndicator: Boolean(employee.topOfRateIndicator),
        probationStatus: Boolean(employee.probationStatus),
        currentActionDescription: currentAction.ActionDesc || 'No action recorded',
        currentReasonDescription: currentReason.ActionRsnDesc || 'No reason recorded',
        currentNotes: actionHistoryRows.length ? (actionHistoryRows[0].notes || '') : '',
        currentBidDisposition: bid.disposition || '',
        personnelArea: employee.personnelArea || '',
        personnelSubArea: employee.personnelSubArea || employee.promoDemoArea || ''
      };

      result.eligibility = {
        disciplinaryRestriction: employee.disciplinaryRestrictionFlag ? 'Yes' : 'None',
        restrictionDate: employee.disciplinaryRestrictionDate || '',
        recallLayoffStatus: employee.recallLayoffStatus || '',
        requiredCertifications: formatList(employee.requiredCertificationFlags),
        licenseExpiration: formatList(employee.licenseExpirationDates),
        medicalFitnessClearance: employee.medicalFitnessClearanceFlag ? 'Cleared' : 'Not Cleared',
        rehireEligibility: employee.rehireEligibility || '',
        priorityRanking: bid.bidPriority || '',
        priorityScenario: bid.priorityScenario || '',
        priorityStatus: bid.priorityStatus || 'Pending',
        priorityAssignedAt: bid.priorityAssignedAt || '',
        priorityRuleDescription: priorityRule.description || ''
      };

      const { ASSESSMENT_TYPE_CODES } = require('../shared/assessment-service');
      // assessmentRows is now { requiredTypes: [{testTypeId, testName}], results: [raw rows] }
      const assessmentData = assessmentRows || { requiredTypes: [], results: [] };
      const requiredTypes = assessmentData.requiredTypes || [];
      const assessmentResults = assessmentData.results || [];

      result.assessments = requiredTypes.map(typeInfo => {
        const typeId = typeInfo.testTypeId;
        // Find the latest result for this test type
        const match = assessmentResults.find(a => String(a.testTypeId || '').trim() === typeId);
        return {
          assessmentType: typeInfo.testName || typeId,
          status: match ? (match.passFail || '') : '',
          assessmentDate: match ? (match.testDate || '') : '',
          assessor: match ? (match.updatedBy || '') : '',
          remarks: match ? (match.testMemo || '') : ''
        };
      });

      result.activePD = activePdRows.map(pd => ({
        pdCode: pd.pdCode || '', description: pd.description || '',
        startDate: pd.startDate || '', endDate: pd.endDate || '', status: pd.status || '',
        recordTracking: pd.recordTracking || '', category: pd.category || '',
        level: pd.level || '', subcategory: pd.subcategory || '',
        functionalArea: pd.functionalArea || '', createdByLanId: pd.createdByLanId || ''
      }));

      result.actionHistory = actionHistoryRows.map(h => ({
        effectiveDate: h.effectiveDate || '',
        actionDescription: (actionById.get(String(h.action_ID || '')) || {}).ActionDesc || '',
        reasonDescription: (reasonById.get(String(h.reason_ID || '')) || {}).ActionRsnDesc || '',
        disposition: h.disposition || '', notes: h.notes || '', userId: h.actedBy || ''
      }));

      // Award Offer
      const award = awardRows && awardRows[0] ? awardRows[0] : null;
      if (award) {
        const howFilledCode = trimText(award.howFilled);
        const contractSectionCode = trimText(award.contractSection);

        const [awardHQ, awardDisp, howFilledRows, contractRows, awardRequisition, awardPosition] = await Promise.all([
          lookup(db, 'Award HQ', Locations, { code: award.headquarter_code }),
          AwardDispositions && award.awardDispositionStatus
            ? lookup(db, 'Award Disposition', AwardDispositions, { AwardDispStat: award.awardDispositionStatus })
            : Promise.resolve({}),
          HowFilledOptions && howFilledCode && /^\d+$/.test(howFilledCode)
            ? safeRead('HowFilled', () => db.read(HowFilledOptions).where({ HowFilledCd: Number(howFilledCode) }).limit(1))
            : Promise.resolve([]),
          ContractSections && contractSectionCode
            ? safeRead('ContractSection', () => db.read(ContractSections).where({ ContractSectionCd: contractSectionCode }))
            : Promise.resolve([]),
          award.requisition_ID && Requisitions
            ? lookup(db, 'Award Requisition', Requisitions, { ID: award.requisition_ID })
            : Promise.resolve({}),
          award.position_positionId && Positions
            ? lookup(db, 'Award Position', Positions, { positionId: award.position_positionId })
            : Promise.resolve({})
        ]);

        const howFilledRow = howFilledRows[0] || {};
        const bidderSubArea = trimText(employee.personnelSubArea);
        const compatibleContract = (contractRows || []).find(r => {
          if (trimText(r.ObsoleteCd).toUpperCase() === 'X') return false;
          const configuredSubArea = trimText(r.PrsnlSubArea);
          if (bidderSubArea && configuredSubArea !== '*' && configuredSubArea !== bidderSubArea) return false;
          const configuredHowFilled = r.HowFilledCd == null ? '' : String(r.HowFilledCd);
          return !howFilledCode || !configuredHowFilled || configuredHowFilled === howFilledCode;
        }) || {};
        const contractArea = compatibleContract.PrsnlSubArea == null ? '' : String(compatibleContract.PrsnlSubArea);

        result.awardOffer = {
          exists: true,
          awardId: award.awardId || '',
          status: award.status || 'Pending',
          awardDispositionStatus: Number(award.awardDispositionStatus || 0),
          awardDispositionDescription: awardDisp.AwardDispStatDesc || '',
          bidStatus: bid.disposition || bidDispositionForAward(award.status, award.awardDispositionStatus, 0, 'Submitted'),
          employeeId: award.employee_employeeId || employeeId || '',
          positionId: award.position_positionId || bid.position_positionId || '',
          positionTitle: awardPosition.positionTitle || '',
          positionStatus: awardPosition.status || '',
          requisitionKey: award.requisition_ID || '',
          requisitionId: awardRequisition.requisitionId || '',
          requisitionDisplay: award.requisition_ID
            ? [awardRequisition.requisitionId || award.requisition_ID, award.position_positionId || '', awardPosition.positionTitle || ''].filter(Boolean).join(' — ')
            : '',
          allocationStatus: award.allocationStatus || '',
          allocatedAt: award.allocatedAt || '',
          allocatedBy: award.allocatedBy || '',
          bidAction: award.bidAction || '',
          bidReason: award.bidReason || '',
          reportDate: award.reportDate || '',
          notes: award.notes || '',
          contractSection: contractSectionCode,
          contractSectionDescription: contractSectionCode ? contractSectionCode + (contractArea ? ' - ' + contractArea : '') : '',
          otherAgreement: award.otherAgreement || '',
          howFilled: howFilledCode,
          howFilledDescription: howFilledCode ? howFilledCode + ' - ' + (howFilledRow.HowFilledDesc || '') : '',
          event: award.event || '',
          eventReason: award.eventReason || '',
          payScaleLevel: award.payScaleLevel || '',
          payRate: award.payRate == null ? null : Number(award.payRate),
          headquarterCode: award.headquarter_code || '',
          headquarterDescription: awardHQ.description || award.headquarter_code || '',
          offerEmailType: 'WORK',
          offerEmailTo: employee.workEmail || award.offerEmailTo || '',
          changedAt: award.changeDateTime || award.modifiedAt || '',
          changedBy: award.changedBy || award.modifiedBy || ''
        };
      }

      return result;
    } catch (error) {
      console.error('[BidExtraInfo] getBidExtraInfo error:', error);
      const statusCode = Number(error && (error.statusCode || error.status || error.code));
      if (statusCode >= 400 && statusCode < 500) throw error;
      return emptyResult();
    }
  };
}

module.exports = { onGetBidExtraInfo };
