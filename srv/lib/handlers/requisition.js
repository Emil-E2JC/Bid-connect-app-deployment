'use strict';

const cdsCompile = require('@sap/cds/lib/compile/cds-compile');
/**
 * Requisition Handlers — save, submit, cancel, bid code update.
 * Shared replaceFlexibleLocations used by both Leader and CJBT services.
 * @module srv/lib/handlers/requisition
 */

const { parseLocationCodes, trimText } = require('../shared/utils');
const { validateLocationCount } = require('../shared/validators');
const { resolveBidCodeForRequisition, onGetEligibleBidCodes } = require('../shared/bid-code-eligibility');
const { triggerApprovalWorkflow } = require('../shared/workflow');
const { triggerCpiPositionUpdate } = require('../shared/cpi-integration');
const { allBiddersFinalForRequisition } = require('../shared/final-status');

// ─── Shared Helper ───────────────────────────────────────────────────────────

/**
 * Replaces the flexible locations composition for a requisition.
 * Deletes all existing entries, then creates the new set.
 */
async function replaceFlexibleLocations(db, requisitionId, locationsCsv) {
  const { RequisitionFlexibleLocations } = db.entities;
  const locationCodes = parseLocationCodes(locationsCsv);

  const existing = await db.read(RequisitionFlexibleLocations)
    .columns('ID')
    .where({ requisition_ID: requisitionId });

  for (const row of existing) {
    await db.delete(RequisitionFlexibleLocations).where({ ID: row.ID });
  }

  for (const code of locationCodes) {
    await db.create(RequisitionFlexibleLocations).entries({
      requisition_ID: requisitionId,
      location_code: code
    });
  }
}

/**
 * Reads the core requisition fields needed by action handlers.
 */
async function readRequisitionForAction(db, requisitionId) {
  const { Requisitions } = db.entities;
  const rows = await db.read(Requisitions)
    .columns(
      'ID', 'requisitionId', 'status', 'approvalStatus',
      'postingDescription', 'desiredQualifications', 'workSchedule', 'bidCode',
      'requisitionStatusCode', 'requisitionStatusReasonCode', 'awardDispositionStatus',
      'contractSection', 'howFilled', 'otherAgreement'
    )
    .where({ ID: requisitionId })
    .limit(1);
  return rows[0] || null;
}


function genericAwardStatusFromDisposition(awardDispositionStatus, currentStatus = 'Pending') {
  const status = Number(awardDispositionStatus || 0);
  if (status === 1 || status === 30) return 'Accepted';
  if (status === 2) return 'AwardFilled';
  if (status === 20 || status === 35) return 'Rescinded';
  if (status >= 50 && status <= 55) return 'Cancelled';
  if (status === 5 || status === 15 || status === 0 || (status >= 70 && status <= 79)) return 'Pending';
  const current = trimText(currentStatus);
  return current || 'Pending';
}

function bidDispositionForAwardState(awardStatus, awardDispositionStatus, fallback = 'Submitted') {
  const source = Number(awardDispositionStatus || 0);
  if (source >= 70 && source <= 77) return 'Hold';
  switch (trimText(awardStatus)) {
    case 'Accepted': case 'AwardFilled': case 'Completed': return 'Awarded';
    case 'Declined': return 'Declined';
    case 'Rescinded': case 'Cancelled': return 'Bypassed';
    default: return 'InProcess';
  }
}

function isSelectable(value) {
  return trimText(value).toUpperCase() === 'Y';
}

async function readActiveAwardForRequisition(db, requisitionId) {
  const { AwardOffers, AwardRequisitionAllocations } = db.entities;
  if (!AwardOffers) return null;

  const awardIds = new Set();
  if (AwardRequisitionAllocations) {
    const allocationRows = await db.read(AwardRequisitionAllocations)
      .columns('award_ID')
      .where({ requisition_ID: requisitionId, status: 'Active', isDeleted: false });
    (allocationRows || []).forEach((row) => { if (row.award_ID) awardIds.add(row.award_ID); });
  }

  const directRows = await db.read(AwardOffers)
    .where({ requisition_ID: requisitionId, allocationStatus: 'Active', isDeleted: false });
  (directRows || []).forEach((row) => { if (row.ID) awardIds.add(row.ID); });

  if (awardIds.size > 1) {
    const error = new Error('More than one active Award is linked to this Requisition. Resolve the Award allocation before editing Requisition Status.');
    error.statusCode = 409;
    throw error;
  }
  if (awardIds.size === 1) {
    const awardId = Array.from(awardIds)[0];
    const rows = await db.read(AwardOffers).where({ ID: awardId, isDeleted: false }).limit(1);
    return rows && rows[0] || null;
  }
  return directRows && directRows[0] || null;
}

async function resolveRequisitionAwardDetailUpdate(db, requisition, data = {}) {
  const hasContractSection = data.contractSection !== undefined && data.contractSection !== null;
  const hasHowFilled = data.howFilled !== undefined && data.howFilled !== null && data.howFilled !== '';
  const hasOtherAgreement = data.otherAgreement !== undefined && data.otherAgreement !== null;
  if (!hasContractSection && !hasHowFilled && !hasOtherAgreement) return null;

  const award = await readActiveAwardForRequisition(db, requisition.ID);
  if (!award) {
    const error = new Error('Contract Section, How Filled, and Other Agreement can be maintained from Requisition Details only when an active Award is linked to the Requisition.');
    error.statusCode = 409;
    throw error;
  }

  const { Employees, ContractSections, HowFilledOptions } = db.entities;
  const contractSection = hasContractSection ? trimText(data.contractSection) : trimText(award.contractSection || requisition.contractSection);
  const otherAgreement = hasOtherAgreement ? trimText(data.otherAgreement) : trimText(award.otherAgreement || requisition.otherAgreement);
  const rawHowFilled = hasHowFilled ? data.howFilled : (award.howFilled == null || String(award.howFilled).trim() === '' ? requisition.howFilled : award.howFilled);
  const howFilledText = rawHowFilled == null ? '' : String(rawHowFilled).trim();
  const howFilled = /^\d+$/.test(howFilledText) ? Number(howFilledText) : null;

  if (!contractSection || !Number.isFinite(howFilled) || !otherAgreement) {
    const error = new Error('Contract Section, How Filled, and Other Agreement are required when maintaining Award details from Requisition Details.');
    error.statusCode = 400;
    throw error;
  }

  if (!HowFilledOptions) {
    const error = new Error('How Filled configuration is unavailable.');
    error.statusCode = 500;
    throw error;
  }
  const howFilledRows = await db.read(HowFilledOptions).where({ HowFilledCd: howFilled }).limit(1);
  if (!howFilledRows || !howFilledRows[0]) {
    const error = new Error(`How Filled ${howFilled} is not configured.`);
    error.statusCode = 400;
    throw error;
  }

  let personnelSubArea = '';
  if (Employees && award.employee_employeeId) {
    const employeeRows = await db.read(Employees)
      .columns('personnelSubArea')
      .where({ employeeId: award.employee_employeeId })
      .limit(1);
    personnelSubArea = trimText(employeeRows && employeeRows[0] && employeeRows[0].personnelSubArea);
  }
  if (!personnelSubArea) {
    const error = new Error('The awarded bidder Personnel Subarea is required to validate Contract Section and How Filled.');
    error.statusCode = 409;
    throw error;
  }

  const contractRows = ContractSections ? await db.read(ContractSections) : [];
  const activeRows = (contractRows || []).filter((row) => {
    if (trimText(row.ObsoleteCd).toUpperCase() === 'X') return false;
    const configuredSubArea = trimText(row.PrsnlSubArea);
    return configuredSubArea === '*' || configuredSubArea === personnelSubArea;
  });
  const wildcardHowFilled = activeRows.some((row) => row.HowFilledCd === null || row.HowFilledCd === undefined || String(row.HowFilledCd).trim() === '');
  const allowedHowFilled = wildcardHowFilled || activeRows.some((row) => String(row.HowFilledCd) === String(howFilled));
  if (!allowedHowFilled) {
    const error = new Error(`How Filled ${howFilled} is not configured for the awarded bidder Personnel Subarea ${personnelSubArea}.`);
    error.statusCode = 400;
    throw error;
  }
  const compatibleContract = activeRows.some((row) => {
    if (trimText(row.ContractSectionCd) !== contractSection) return false;
    const configuredHowFilled = row.HowFilledCd == null ? '' : String(row.HowFilledCd).trim();
    return !configuredHowFilled || configuredHowFilled === String(howFilled);
  });
  if (!compatibleContract) {
    const error = new Error(`Contract Section ${contractSection} is not active for How Filled ${howFilled} and the awarded bidder Personnel Subarea ${personnelSubArea}.`);
    error.statusCode = 400;
    throw error;
  }

  const requisitionUpdate = {
    contractSection,
    howFilled,
    otherAgreement
  };
  const awardUpdate = {
    contractSection,
    howFilled: String(howFilled),
    otherAgreement
  };
  const changed = trimText(requisition.contractSection) !== contractSection ||
    String(requisition.howFilled == null ? '' : requisition.howFilled) !== String(howFilled) ||
    trimText(requisition.otherAgreement) !== otherAgreement ||
    trimText(award.contractSection) !== contractSection ||
    String(award.howFilled == null ? '' : award.howFilled) !== String(howFilled) ||
    trimText(award.otherAgreement) !== otherAgreement;

  return { award, awardUpdate, requisitionUpdate, changed };
}

async function persistRequisitionAwardDetailUpdate(db, resolution, actor) {
  if (!resolution || !resolution.award || !resolution.changed) return;
  const { AwardOffers } = db.entities;
  if (!AwardOffers) return;
  await db.update(AwardOffers).set(Object.assign({}, resolution.awardUpdate, {
    changeDateTime: new Date().toISOString(),
    changedBy: trimText(actor) || 'anonymous'
  })).where({ ID: resolution.award.ID, isDeleted: false });
}

async function resolveAwardDispositionFromRequisition(db, requisition, award, reqStat, reqReason, requestedAwardDispositionStatus = null) {
  const { AwardDispositions, NextAvailableAwardDispositions } = db.entities;
  if (!AwardDispositions) return null;

  const normalizedReqStat = Number(reqStat);
  const normalizedReqReason = trimText(reqReason);
  const candidates = await db.read(AwardDispositions)
    .columns('AwardDispStat', 'AwardDispStatDesc', 'ReqStat', 'ReqStatReas', 'Selectable')
    .where({ ReqStat: normalizedReqStat, ReqStatReas: normalizedReqReason });
  if (!candidates || !candidates.length) {
    const error = new Error(`No Award Disposition is configured for Requisition Status/Reason ${normalizedReqStat}/${normalizedReqReason}.`);
    error.statusCode = 409;
    throw error;
  }

  const awardDispositionValue = award && award.awardDispositionStatus != null
    ? award.awardDispositionStatus
    : requisition && requisition.awardDispositionStatus;
  const currentDisposition = awardDispositionValue === null || awardDispositionValue === undefined || awardDispositionValue === ''
    ? null
    : Number(awardDispositionValue);
  const requestedDisposition = requestedAwardDispositionStatus === null || requestedAwardDispositionStatus === undefined || requestedAwardDispositionStatus === ''
    ? null
    : Number(requestedAwardDispositionStatus);

  let allowedTargets = null;
  if (Number.isFinite(currentDisposition) && NextAvailableAwardDispositions) {
    const transitions = await db.read(NextAvailableAwardDispositions)
      .columns('NextStatus', 'Selectable')
      .where({ CurrentStatus: currentDisposition });
    allowedTargets = new Set((transitions || [])
      .filter((row) => isSelectable(row.Selectable))
      .map((row) => Number(row.NextStatus)));
  }

  const eligible = candidates.filter((row) => {
    const target = Number(row.AwardDispStat);
    // AwardDispositions.Selectable governs direct/manual Award/Requisition state
    // maintenance. Action-driven mappings continue to be governed separately by
    // ApplicantActionReasons + NextAvailableAwardDispositions.
    if (!isSelectable(row.Selectable)) return false;
    if (!Number.isFinite(currentDisposition)) return true;
    if (target === currentDisposition) return true;
    return allowedTargets ? allowedTargets.has(target) : false;
  });

  if (Number.isFinite(requestedDisposition)) {
    const selected = eligible.find((row) => Number(row.AwardDispStat) === requestedDisposition);
    if (!selected) {
      const configured = candidates.find((row) => Number(row.AwardDispStat) === requestedDisposition);
      if (!configured) {
        const error = new Error(`Award Disposition ${requestedDisposition} does not map to Requisition Status/Reason ${normalizedReqStat}/${normalizedReqReason}.`);
        error.statusCode = 409;
        throw error;
      }
      if (!isSelectable(configured.Selectable)) {
        const error = new Error(`Award Disposition ${requestedDisposition} - ${trimText(configured.AwardDispStatDesc)} is not selectable for direct maintenance.`);
        error.statusCode = 409;
        throw error;
      }
      const error = new Error(`Award Disposition ${requestedDisposition} is not an allowed selectable transition from the current Award Disposition ${Number.isFinite(currentDisposition) ? currentDisposition : 'blank'}.`);
      error.statusCode = 409;
      throw error;
    }
    return selected;
  }

  if (eligible.length === 1) return eligible[0];
  if (!eligible.length) {
    const error = new Error(
      `Requisition Status/Reason ${normalizedReqStat}/${normalizedReqReason} is not available through a selectable Award Disposition from the current Award state.`
    );
    error.statusCode = 409;
    throw error;
  }

  const options = eligible.map((row) => `${row.AwardDispStat} - ${trimText(row.AwardDispStatDesc)}`).join(', ');
  const error = new Error(
    `Requisition Status/Reason ${normalizedReqStat}/${normalizedReqReason} maps to multiple selectable Award Dispositions (${options}). Select the Award Disposition explicitly.`
  );
  error.statusCode = 409;
  throw error;
}

async function syncAwardFromRequisitionStatus(db, requisition, reqStat, reqReason, actor, requestedAwardDispositionStatus = null, awardDetailResolution = null) {
  const { AwardOffers, BidSubmissions } = db.entities;
  const award = awardDetailResolution && awardDetailResolution.award
    ? awardDetailResolution.award
    : await readActiveAwardForRequisition(db, requisition.ID);
  const disposition = await resolveAwardDispositionFromRequisition(
    db, requisition, award, reqStat, reqReason, requestedAwardDispositionStatus
  );
  if (!disposition) return { award, awardDisposition: null, ecWarning: '' };

  // A Requisition can legitimately be closed/cancelled after all bidders reach
  // final status even when no active Award Offer exists. Persist the governed
  // Award Disposition on the Requisition, but there is no Award Offer to update.
  if (!award || !AwardOffers) {
    return { award: null, awardDisposition: disposition, nextAwardStatus: '', ecWarning: '' };
  }

  const nextDisposition = Number(disposition.AwardDispStat);
  const previousDisposition = award.awardDispositionStatus == null ? null : Number(award.awardDispositionStatus);
  const nextAwardStatus = genericAwardStatusFromDisposition(nextDisposition, award.status);
  const now = new Date().toISOString();
  const awardUpdate = Object.assign({}, awardDetailResolution && awardDetailResolution.awardUpdate || {}, {
    awardDispositionStatus: nextDisposition,
    status: nextAwardStatus,
    changeDateTime: now,
    changedBy: trimText(actor) || 'anonymous'
  });

  let correlationId = '';
  const enteringAwardFilled = nextDisposition === 2 && previousDisposition !== 2;
  if (enteringAwardFilled) {
    correlationId = `REQ-EDIT-${trimText(award.awardId || award.ID).slice(0, 70)}-${Date.now()}`.slice(0, 120);
    Object.assign(awardUpdate, {
      ecTriggerStatus: 'PENDING',
      ecTriggeredAt: null,
      ecTriggerMessage: null,
      ecCorrelationId: correlationId
    });
  }

  await db.update(AwardOffers).set(awardUpdate).where({ ID: award.ID, isDeleted: false });

  if (BidSubmissions && award.bid_ID) {
    const bidRows = await db.read(BidSubmissions).columns('disposition').where({ ID: award.bid_ID, isDeleted: false }).limit(1);
    const currentBidDisposition = bidRows && bidRows[0] && bidRows[0].disposition || 'Submitted';
    await db.update(BidSubmissions).set({
      disposition: bidDispositionForAwardState(nextAwardStatus, nextDisposition, currentBidDisposition)
    }).where({ ID: award.bid_ID, isDeleted: false });
  }

  let ecWarning = '';
  if (enteringAwardFilled) {
    const effectiveAward = Object.assign({}, award, awardUpdate);
    const result = await triggerCpiPositionUpdate({ db, bidId: award.bid_ID, award: effectiveAward });
    if (result && result.success) {
      await db.update(AwardOffers).set({
        ecTriggerStatus: 'SUCCESS',
        ecTriggeredAt: new Date().toISOString(),
        ecTriggerMessage: trimText(result.message).slice(0, 1000),
        ecCorrelationId: correlationId
      }).where({ ID: award.ID });
    } else {
      ecWarning = trimText(result && result.message || 'EC Position Update failed.').slice(0, 1000);
      await db.update(AwardOffers).set({
        ecTriggerStatus: 'ERROR',
        ecTriggerMessage: ecWarning,
        ecCorrelationId: correlationId
      }).where({ ID: award.ID });
    }
  }

  return { award, awardDisposition: disposition, nextAwardStatus, ecWarning };
}

// ─── Action Handlers ─────────────────────────────────────────────────────────

function onSave(db) {
  return async (req) => {
    const requisitionUuid = req.params[0]?.ID;
    if (!requisitionUuid) return req.error(400, 'Requisition ID is missing.');

    const requisition = await readRequisitionForAction(db, requisitionUuid);
    if (!requisition) return req.error(404, 'Requisition not found.');
    if (requisition.status !== 'Draft') {
      // return req.error(409, 'Only a Draft requisition can be saved as draft.');
    }

    const {
      reasonForVacancy, postingDescription, desiredQualifications,
      flexibleLocationsCsv, workSchedule, bidCode
    } = req.data;
    const locationCodes = parseLocationCodes(flexibleLocationsCsv);
    validateLocationCount(locationCodes);

    const { Requisitions } = db.entities;
    await db.update(Requisitions).set({
      // status: 'Draft',
      // approvalStatus: 'Draft',
      reasonForVacancy_code: reasonForVacancy || null,
      postingDescription: postingDescription || requisition.postingDescription || '',
      desiredQualifications: desiredQualifications || requisition.desiredQualifications || '',
      workSchedule: workSchedule || requisition.workSchedule || '',
      bidCode: await resolveBidCodeForRequisition(db, requisitionUuid, typeof bidCode === 'string' ? bidCode : requisition.bidCode)
    }).where({ ID: requisitionUuid });

    await replaceFlexibleLocations(db, requisitionUuid, locationCodes.join(','));

    return {
      success: true,
      message: `Requisition ${requisition.requisitionId || requisitionUuid} has been saved successfully.`
    };
  };
}


function onSendToApproval(db) {
  return async (req) => {
    const requisitionUuid = req.params[0]?.ID;
    if (!requisitionUuid) return req.error(400, 'Requisition ID is missing.');

    const requisition = await readRequisitionForAction(db, requisitionUuid);
    if (!requisition) return req.error(404, 'Requisition not found.');
    if (requisition.status !== 'Draft') {
      return req.error(409, 'Only a Draft requisition can be submitted for approval.');
    }

    const {
      reasonForVacancy, postingDescription, desiredQualifications,
      flexibleLocationsCsv, workSchedule, bidCode
    } = req.data;

    if (!reasonForVacancy) return req.error(400, 'Reason for Vacancy is required.');

    const locationCodes = parseLocationCodes(flexibleLocationsCsv);
    validateLocationCount(locationCodes);
    const resolvedBidCode = await resolveBidCodeForRequisition(
      db,
      requisitionUuid,
      typeof bidCode === 'string' ? bidCode : requisition.bidCode
    );

    const { Requisitions,Employees } = db.entities;
    
  
const currentUser = req.user.id;
console.log('[SendToApproval] Current user:', currentUser);
  const supervisorEmployeeId = await db.read(Employees).columns('supervisor_employeeId') .where({ workEmail: currentUser}).limit(1);
console.log('[SendToApproval] Employee lookup result:', JSON.stringify(supervisorEmployeeId));
if( !supervisorEmployeeId[0]){  return req.error(400,'Employee record not found for user: ' + currentUser)}

  const approverEmployeeId= supervisorEmployeeId[0].supervisor_employeeId;

const supervisorEmail = await db.read(Employees).columns('workEmail') .where({ employeeId:approverEmployeeId}).limit(1);
if( !supervisorEmail[0]){ return req.error(400,'Employee record not found');}


const aApprovers = [];
aApprovers.push( supervisorEmail[0].workEmail);

    
    // Trigger SBPA approval workflow
    var workflowResult = await triggerApprovalWorkflow({
      requisitionId: requisitionUuid,
       approvers : aApprovers,
     submittedBy: trimText(req.user && req.user.id)
    });




    if (!workflowResult.success) {
      return {
        success: false,
        message: `The approval workflow could not be triggered: ${workflowResult.message || 'Unknown error'}`
      };
    }

    await db.update(Requisitions).set({
      status: 'Submitted',
      approvalStatus: 'Pending',
      reasonForVacancy_code: reasonForVacancy,
      postingDescription: postingDescription || requisition.postingDescription || '',
      desiredQualifications: desiredQualifications || requisition.desiredQualifications || '',
      workSchedule: workSchedule || '',
      bidCode: resolvedBidCode,
      submittedAt: new Date().toISOString()
    }).where({ ID: requisitionUuid });

    await replaceFlexibleLocations(db, requisitionUuid, locationCodes.join(','));


    return {
      success: true,
      message: `Requisition ${requisition.requisitionId || requisitionUuid} has been sent for approval successfully.`
    };
  };
}

function onCancel(db) {
  return async (req) => {
    const requisitionUuid = req.params[0]?.ID;
    if (!requisitionUuid) return req.error(400, 'Requisition ID is missing.');

    const requisition = await readRequisitionForAction(db, requisitionUuid);
    if (!requisition) return req.error(404, 'Requisition not found.');
    if (requisition.status === 'Cancelled') {
      return { success: true, message: 'Requisition is already cancelled.' };
    }

    const { Requisitions, RequisitionPositions, Positions } = db.entities;

    // A Draft that was never submitted is not business history. Cancelling it
    // removes the Draft and its child selections so the Position is immediately
    // available for a new Requisition.
    if (requisition.status === 'Draft') {
      await replaceFlexibleLocations(db, requisitionUuid, '');
      if (RequisitionPositions) await db.delete(RequisitionPositions).where({ requisition_ID: requisitionUuid });
      await db.delete(Requisitions).where({ ID: requisitionUuid });
      return { success: true, message: 'Draft Requisition deleted.' };
    }

    // Snapshot position.manager into hiringLeader at close/cancel time
    // so the record preserves who the hiring leader was at this point.
    let hiringLeaderSnapshot = requisition.hiringLeader_employeeId;
    if (Positions && requisition.primaryPosition_positionId) {
      const posRows = await db.read(Positions).columns('manager_employeeId')
        .where({ positionId: requisition.primaryPosition_positionId }).limit(1);
      if (posRows[0] && posRows[0].manager_employeeId) {
        hiringLeaderSnapshot = posRows[0].manager_employeeId;
      }
    }

    await db.update(Requisitions).set({
      status: 'Cancelled',
      approvalStatus: 'Cancelled',
      hiringLeader_employeeId: hiringLeaderSnapshot
    }).where({ ID: requisitionUuid });

    return { success: true, message: 'Requisition cancelled.' };
  };
}

function onUpdateBidCode(db) {
  return async (req) => {
    const requisitionUuid = req.params[0]?.ID;
    if (!requisitionUuid) return req.error(400, 'Requisition ID is missing.');

    const requisition = await readRequisitionForAction(db, requisitionUuid);
    if (!requisition) return req.error(404, 'Requisition not found.');

    // Closed, Cancelled, and ReleasedURA requisitions are not editable.
    const NON_EDITABLE_STATUSES = ['Closed', 'Cancelled', 'ReleasedURA'];
    if (NON_EDITABLE_STATUSES.includes(requisition.status)) {
      return req.error(409, `Requisition cannot be modified in status '${requisition.status}'.`);
    }

    const { Requisitions, AwardDispositions, RequisitionStatuses, RequisitionStatusReasons } = db.entities;
    const isOpenApproved = requisition.status === 'Open' && requisition.approvalStatus === 'Approved';
    const rawStatusCode = req.data.requisitionStatusCode;
    const rawReasonCode = req.data.requisitionStatusReasonCode;
    const rawAwardDisposition = req.data.awardDispositionStatus;
    const awardDetailResolution = await resolveRequisitionAwardDetailUpdate(db, requisition, req.data);
    const requestedStatusCode = rawStatusCode === undefined || rawStatusCode === null || rawStatusCode === ''
      ? null
      : Number(rawStatusCode);
    const requestedReasonCode = trimText(rawReasonCode);
    const requestedAwardDisposition = rawAwardDisposition === undefined || rawAwardDisposition === null || rawAwardDisposition === ''
      ? null
      : Number(rawAwardDisposition);
    const hasStatusCode = Number.isFinite(requestedStatusCode) && requestedStatusCode > 0;
    const hasReasonCode = Boolean(requestedReasonCode);
    const hasAnyStatusOverridePayload = hasStatusCode || hasReasonCode;
    const hasCompleteStatusOverride = hasStatusCode && hasReasonCode;
    const hasAwardDispositionPayload = Number.isFinite(requestedAwardDisposition) && requestedAwardDisposition >= 0;
    const currentStatusCode = requisition.requisitionStatusCode == null ? null : Number(requisition.requisitionStatusCode);
    const currentReasonCode = trimText(requisition.requisitionStatusReasonCode);
    const currentAwardDisposition = requisition.awardDispositionStatus == null ? null : Number(requisition.awardDispositionStatus);
    const statusOverrideChanged = hasCompleteStatusOverride &&
      (requestedStatusCode !== currentStatusCode || requestedReasonCode !== currentReasonCode);
    const awardDispositionChanged = hasAwardDispositionPayload && requestedAwardDisposition !== currentAwardDisposition;
    const requestedBidCode = typeof req.data.bidCode === 'string' ? trimText(req.data.bidCode) : trimText(requisition.bidCode);
    const currentBidCode = trimText(requisition.bidCode);
    const bidCodeChanged = requestedBidCode !== currentBidCode;

    let currentAwardDispositionRow = null;
    if (requisition.awardDispositionStatus != null) {
      const awardRows = await db.read(AwardDispositions)
        .columns('AwardDispStat', 'Selectable')
        .where({ AwardDispStat: Number(requisition.awardDispositionStatus) })
        .limit(1);
      currentAwardDispositionRow = awardRows[0] || null;
    }
    const allBiddersFinal = await allBiddersFinalForRequisition(db, requisitionUuid);
    const statusOverrideAllowed = requisition.approvalStatus === 'Approved' &&
      requisition.status !== 'Draft' && requisition.status !== 'Cancelled' &&
      ((currentAwardDispositionRow && isSelectable(currentAwardDispositionRow.Selectable)) || allBiddersFinal);

    if (!isOpenApproved && !statusOverrideAllowed) {
      return req.error(409, 'This Requisition is view-only for Staffing Agent maintenance.');
    }
    if (bidCodeChanged && !isOpenApproved) {
      return req.error(409, 'Bid Code can only be changed for an Open, Approved Requisition.');
    }
    if (hasAnyStatusOverridePayload && !hasCompleteStatusOverride && !hasAwardDispositionPayload) {
      return req.error(400, 'Select both a Requisition Status and Requisition Status Reason.');
    }

    const update = {};
    if (awardDetailResolution && awardDetailResolution.changed) {
      Object.assign(update, awardDetailResolution.requisitionUpdate);
    }
    let reverseSync = null;
    if (isOpenApproved) {
      update.bidCode = await resolveBidCodeForRequisition(db, requisitionUuid, requestedBidCode);
    }

    if (statusOverrideChanged || awardDispositionChanged) {
      if (!statusOverrideAllowed) {
        return req.error(409, 'Requisition/Award state is fixed until its current Award Disposition is selectable or every bidder on the linked Posting is in a final status.');
      }

      let nextStatusCode = requestedStatusCode;
      let nextReasonCode = requestedReasonCode;

      // Award Disposition is visible on Requisition Details and is part of the
      // same governed state mapping. If the user selected it explicitly, derive
      // the paired Requisition Status/Reason when they were not supplied.
      if (hasAwardDispositionPayload) {
        const targetRows = await db.read(AwardDispositions)
          .columns('AwardDispStat', 'AwardDispStatDesc', 'ReqStat', 'ReqStatReas', 'Selectable')
          .where({ AwardDispStat: requestedAwardDisposition })
          .limit(1);
        const targetRow = targetRows[0];
        if (!targetRow) return req.error(400, `Award Disposition ${requestedAwardDisposition} is not configured.`);
        const mappedStatusCode = Number(targetRow.ReqStat);
        const mappedReasonCode = trimText(targetRow.ReqStatReas);
        if (hasCompleteStatusOverride &&
            (nextStatusCode !== mappedStatusCode || nextReasonCode !== mappedReasonCode)) {
          return req.error(400,
            `Award Disposition ${requestedAwardDisposition} maps to Requisition Status/Reason ` +
            `${mappedStatusCode}/${mappedReasonCode}. Select the configured combination.`);
        }
        // The Award Disposition mapping is authoritative. Derive the exact pair
        // even if the client Reason dropdown was blank/stale.
        nextStatusCode = mappedStatusCode;
        nextReasonCode = mappedReasonCode;
      }

      if (!Number.isFinite(nextStatusCode) || nextStatusCode <= 0 || !nextReasonCode) {
        return req.error(400, 'Select a Requisition Status, Requisition Status Reason, and Award Disposition.');
      }

      const statusRows = await db.read(RequisitionStatuses)
        .columns('ReqStat', 'ReqStatDesc')
        .where({ ReqStat: nextStatusCode })
        .limit(1);
      const statusRow = statusRows[0];
      if (!statusRow) return req.error(400, `Requisition Status ${nextStatusCode} is not configured.`);

      const reasonRows = await db.read(RequisitionStatusReasons)
        .columns('ReqStat', 'ReqStatReas', 'ReqStatReasDesc')
        .where({ ReqStat: nextStatusCode, ReqStatReas: nextReasonCode })
        .limit(1);
      if (!reasonRows[0]) {
        return req.error(400, `Requisition Status Reason ${nextStatusCode}/${nextReasonCode} is not configured.`);
      }

      // Reverse-resolve the Award Disposition using the exact same mappings that
      // drive Award -> Requisition. Manual targets must have Selectable=Y in the
      // Award Disposition master and, when a current Award state exists, a
      // Selectable=Y row in Next Available Award Dispositions.
      reverseSync = await syncAwardFromRequisitionStatus(
        db, requisition, nextStatusCode, nextReasonCode, req.user && req.user.id,
        hasAwardDispositionPayload ? requestedAwardDisposition : null,
        awardDetailResolution
      );
      if (!reverseSync || !reverseSync.awardDisposition) {
        return req.error(409, 'The selected Requisition Status/Reason does not resolve to an allowed Award Disposition.');
      }

      update.status = statusRow.ReqStatDesc;
      update.requisitionStatusCode = nextStatusCode;
      update.requisitionStatusReasonCode = nextReasonCode;
      update.awardDispositionStatus = Number(reverseSync.awardDisposition.AwardDispStat);
    }

    if (!reverseSync && awardDetailResolution && awardDetailResolution.changed) {
      await persistRequisitionAwardDetailUpdate(db, awardDetailResolution, req.user && req.user.id);
    }

    if (Object.keys(update).length === 0) {
      return { success: true, message: `No changes were required for Requisition ${requisition.requisitionId || requisitionUuid}.` };
    }

    // Snapshot position.manager into hiringLeader when transitioning to a closed status
    const CLOSED_STATUS_NAMES = ['Closed', 'Cancelled', 'ReleasedURA'];
    if (update.status && CLOSED_STATUS_NAMES.includes(update.status)) {
      const { Positions } = db.entities;
      if (Positions && requisition.primaryPosition_positionId) {
        const posRows = await db.read(Positions).columns('manager_employeeId')
          .where({ positionId: requisition.primaryPosition_positionId }).limit(1);
        if (posRows[0] && posRows[0].manager_employeeId) {
          update.hiringLeader_employeeId = posRows[0].manager_employeeId;
        }
      }
    }

    await db.update(Requisitions).set(update).where({ ID: requisitionUuid, isDeleted: false });

    const reverseMessage = reverseSync && reverseSync.awardDisposition
      ? ` Award Disposition synchronized to ${reverseSync.awardDisposition.AwardDispStat} - ${trimText(reverseSync.awardDisposition.AwardDispStatDesc)}.`
      : '';
    const ecMessage = reverseSync && reverseSync.ecWarning
      ? ` EC update could not be completed and is recorded for follow-up: ${reverseSync.ecWarning}`
      : '';

    return {
      success: true,
      message: `Requisition ${requisition.requisitionId || requisitionUuid} has been updated successfully.${reverseMessage}${ecMessage}`
    };
  };
}

module.exports = {
  replaceFlexibleLocations,
  readRequisitionForAction,
  onSave,
  onSendToApproval,
  onCancel,
  onUpdateBidCode,
  onGetEligibleBidCodes,
  _test: {
    genericAwardStatusFromDisposition,
    bidDispositionForAwardState,
    readActiveAwardForRequisition,
    resolveAwardDispositionFromRequisition,
    resolveRequisitionAwardDetailUpdate,
    syncAwardFromRequisitionStatus
  }
};
