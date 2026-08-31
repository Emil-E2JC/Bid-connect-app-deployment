'use strict';

/**
 * Bid Action Handlers — state machine for bid actions, award offer lifecycle.
 * Includes: loadAvailableBidActionOptions, submitAction, saveAwardOffer.
 * @module srv/lib/handlers/bid-action
 */

const { uuid } = require('@sap/cds/lib/utils/cds-utils');
const { trimText, uniqueValues, matchesConfigurationValue, transitionSpecificity, VALID_AWARD_STATUSES } = require('../shared/utils');
const { resequencePostingBids } = require('../shared/bid-ranking');
const { triggerCpiRequisition } = require('../shared/cpi-integration');
const { awardReportDateLimit, validateAwardReportDate } = require('../shared/award-lifecycle');

const PRIORITY_CODE_PATTERN = /^[A-Z0-9]{1,3}$/;
const SHARE_WITH_LEADER_ACTION_TYPE = 910;
const RELEASE_ALLOCATION_STATUSES = new Set(['Declined', 'Rescinded', 'Cancelled']);
const normalizePriorityCode = (value) => trimText(value).toUpperCase();

const isTrueFlag = (value) => {
  if (value === true || value === 1) return true;
  const normalized = String(value == null ? '' : value).trim().toLowerCase();
  return normalized === '1' || normalized === '1.0' || normalized === 'true' || normalized === 'x' || normalized === 'y' || normalized === 'yes';
};

// ─── Award Status Derivation ─────────────────────────────────────────────────

function normalizeAwardStatus(value, fallback = 'Pending') {
  const normalized = trimText(value);
  if (!normalized) return fallback;
  if (!VALID_AWARD_STATUSES.has(normalized)) {
    const error = new Error(`Award Status ${normalized} is not supported.`);
    error.statusCode = 400;
    throw error;
  }
  return normalized;
}

function genericAwardStatusFromDisposition(awardDispositionStatus, currentStatus = 'Pending') {
  const s = Number(awardDispositionStatus || 0);
  if (s === 1 || s === 30) return 'Accepted';
  if (s === 2) return 'AwardFilled';
  if (s === 20 || s === 35) return 'Rescinded';
  if (s >= 50 && s <= 55) return 'Cancelled';
  if (s === 5 || s === 15 || s === 0 || (s >= 70 && s <= 79)) return 'Pending';
  return normalizeAwardStatus(currentStatus, 'Pending');
}

function genericAwardStatusFromSource(actionType, awardDispositionStatus, currentStatus = 'Pending') {
  const action = Number(actionType || 0);
  const source = Number(awardDispositionStatus || 0);
  if (!source && action === 30) return 'Offered';
  // Action 45 is explicitly Rescind Award. Keep the configured source
  // Award Disposition (for example 20 or 50) for audit/reporting, while the
  // normalized Award Offer lifecycle state is always Rescinded.
  if (action === 45) return 'Rescinded';
  if (!source && action === 35) return 'Rescinded';
  if (!source && action === 70) return 'Declined';
  return genericAwardStatusFromDisposition(source, currentStatus);
}

function bidDispositionForAward(awardStatus, awardDispositionStatus, actionType, fallback = 'Submitted') {
  const action = Number(actionType || 0);
  const source = Number(awardDispositionStatus || 0);
  if (action === 70) return 'Declined';
  if (source >= 70 && source <= 77) return 'Hold';
  switch (normalizeAwardStatus(awardStatus, 'Pending')) {
    case 'Accepted': case 'AwardFilled': case 'Completed': return 'Awarded';
    case 'Declined': return 'Declined';
    case 'Rescinded': case 'Cancelled': return 'Bypassed';
    default: return 'InProcess';
  }
}

/**
 * Keep the Bid disposition aligned with direct staffing actions that do not
 * create/update an Award Offer. Award lifecycle actions continue to use the
 * award-derived disposition above. This is intentionally centralized here so
 * single and Mass Action execute the same state transition.
 */
function bidDispositionForAction(actionType, awardDerivedDisposition, currentDisposition = 'Submitted') {
  const action = Number(actionType || 0);
  switch (action) {
    case 10: return 'Bypassed';      // Bypass
    case 15: return 'NotSelected';   // No Offer
    case 20: return 'Hold';          // Procedural Hold
    case 30: return 'InProcess';     // Offer Made, before Award
    default: return awardDerivedDisposition || currentDisposition || 'Submitted';
  }
}

// ─── Award Validation ────────────────────────────────────────────────────────

function resolveAwardDispositionForAction({ selected, existingDisposition, requestedDisposition, actionCreatesAward }) {
  const mappedActionDisposition = selected && selected.awardDispositionStatus != null
    ? Number(selected.awardDispositionStatus) : null;
  const hasMappedActionDisposition = Number.isFinite(mappedActionDisposition);

  if (selected && actionCreatesAward && !hasMappedActionDisposition) {
    const error = new Error('The selected Award Action Reason does not have an Award Disposition configured.');
    error.statusCode = 409;
    throw error;
  }

  let sourceDisposition;
  if (selected) {
    if (hasMappedActionDisposition) {
      sourceDisposition = mappedActionDisposition;
    } else if (existingDisposition !== null) {
      sourceDisposition = existingDisposition;
    } else if (requestedDisposition != null && Number.isFinite(Number(requestedDisposition))) {
      sourceDisposition = Number(requestedDisposition);
    } else {
      sourceDisposition = 0;
    }
  } else {
    sourceDisposition = requestedDisposition;
    if (sourceDisposition == null || !Number.isFinite(Number(sourceDisposition))) {
      sourceDisposition = existingDisposition !== null ? existingDisposition : 0;
    }
  }

  return {
    sourceDisposition: Number(sourceDisposition || 0),
    mappedActionDisposition,
    hasMappedActionDisposition
  };
}

async function readAwardOffer(db, bidId) {
  const entity = db.entities.AwardOffers;
  if (!entity) return null;
  const rows = await db.read(entity).where({ bid_ID: bidId, isDeleted: false }).orderBy('changeDateTime desc').limit(1);
  return rows && rows[0] ? rows[0] : null;
}

async function readAwardDisposition(db, status) {
  const { AwardDispositions } = db.entities;
  if (!AwardDispositions || status == null || status === '') return null;
  const rows = await db.read(AwardDispositions).where({ AwardDispStat: Number(status) }).limit(1);
  return rows && rows[0] ? rows[0] : null;
}

async function validateAwardDispositionTransition(db, currentStatus, nextStatus, requireTargetSelectable = false) {
  const current = Number(currentStatus || 0);
  const next = Number(nextStatus || 0);
  const target = await readAwardDisposition(db, next);
  if (!target) {
    const error = new Error(`Award Status ${next} is not configured in Award Dispositions.`);
    error.statusCode = 400;
    throw error;
  }
  if (requireTargetSelectable && trimText(target.Selectable).toUpperCase() !== 'Y') {
    const error = new Error(`Award Status ${next} - ${trimText(target.AwardDispStatDesc)} is not selectable for direct maintenance.`);
    error.statusCode = 400;
    throw error;
  }
  if (current === next) return target;

  const { NextAvailableAwardDispositions } = db.entities;
  const rows = NextAvailableAwardDispositions
    ? await db.read(NextAvailableAwardDispositions).where({ CurrentStatus: current, NextStatus: next })
    : [];
  const permitted = (rows || []).some(r => trimText(r.Selectable).toUpperCase() === 'Y');
  if (!permitted) {
    const currentRow = await readAwardDisposition(db, current);
    const currentLabel = currentRow ? `${current} - ${trimText(currentRow.AwardDispStatDesc)}` : String(current);
    const nextLabel = `${next} - ${trimText(target.AwardDispStatDesc)}`;
    const error = new Error(`Award Status transition from ${currentLabel} to ${nextLabel} is not configured as selectable.`);
    error.statusCode = 400;
    throw error;
  }
  return target;
}

async function activeContractRowsForEmployee(db, employee = {}) {
  const { ContractSections } = db.entities;
  if (!ContractSections) return [];
  const personnelSubArea = trimText(employee.personnelSubArea);
  if (!personnelSubArea) return [];
  const rows = await db.read(ContractSections);
  const matchesSubArea = (configured) => {
    const value = trimText(configured);
    return value === '*' || value === personnelSubArea;
  };
  return (rows || [])
    .filter(r => trimText(r.ObsoleteCd).toUpperCase() !== 'X' && matchesSubArea(r.PrsnlSubArea))
    .sort((a, b) => Number(a.ID || 0) - Number(b.ID || 0) || trimText(a.ContractSectionCd).localeCompare(trimText(b.ContractSectionCd)));
}

function deriveAwardPicklistDefaults(contractRows = []) {
  const preferred = contractRows.find(row => trimText(row.ContractSectionCd) && row.HowFilledCd !== null && row.HowFilledCd !== undefined && String(row.HowFilledCd).trim()) ||
    contractRows.find(row => trimText(row.ContractSectionCd)) || contractRows[0] || null;
  if (!preferred) return { contractSection: null, howFilled: null };
  return {
    contractSection: trimText(preferred.ContractSectionCd) || null,
    howFilled: preferred.HowFilledCd === null || preferred.HowFilledCd === undefined || String(preferred.HowFilledCd).trim() === ''
      ? null : String(preferred.HowFilledCd)
  };
}

async function validateAwardPicklists(db, input, existing = {}, employee = {}) {
  const { HowFilledOptions } = db.entities;
  const howFilled = input.howFilled !== null ? input.howFilled : trimText(existing.howFilled);
  const contractSection = input.contractSection !== null ? input.contractSection : trimText(existing.contractSection);
  const personnelSubArea = trimText(employee.personnelSubArea);
  const employeeRows = await activeContractRowsForEmployee(db, employee);

  if (howFilled) {
    if (!/^\d+$/.test(howFilled)) {
      const error = new Error('Select How Filled from the configured How Filled table.');
      error.statusCode = 400;
      throw error;
    }
    const rows = await db.read(HowFilledOptions).where({ HowFilledCd: Number(howFilled) }).limit(1);
    if (!rows || !rows[0]) {
      const error = new Error(`How Filled ${howFilled} is not configured.`);
      error.statusCode = 400;
      throw error;
    }
  }

  if (howFilled && personnelSubArea) {
    const allowedHowFilled = employeeRows.some(r =>
      r.HowFilledCd === null || r.HowFilledCd === undefined || String(r.HowFilledCd).trim() === '' ||
      String(r.HowFilledCd) === String(howFilled)
    );
    if (!allowedHowFilled) {
      const error = new Error(`How Filled ${howFilled} is not configured for Employee Personnel Subarea ${personnelSubArea}.`);
      error.statusCode = 400;
      throw error;
    }
  }

  if (contractSection) {
    const compatible = employeeRows.some(r => {
      if (trimText(r.ContractSectionCd) !== contractSection) return false;
      const configuredHowFilled = r.HowFilledCd == null ? '' : String(r.HowFilledCd);
      return !howFilled || !configuredHowFilled || configuredHowFilled === String(howFilled);
    });
    if (!compatible) {
      const error = new Error(
        `Contract Section ${contractSection} is not active for the selected How Filled value ` +
        `and the bidder's Personnel Subarea ${personnelSubArea || '*'}.`
      );
      error.statusCode = 400;
      throw error;
    }
  }
}

async function readRequisitionStatusMapping(db, awardDispositionStatus) {
  const { AwardDispositions, RequisitionStatuses, RequisitionStatusReasons } = db.entities;
  const disposition = await readAwardDisposition(db, awardDispositionStatus);
  if (!disposition) return null;
  if (!RequisitionStatuses || !RequisitionStatusReasons) {
    const error = new Error('Requisition Status configuration is not available on the database service.');
    error.statusCode = 503;
    throw error;
  }
  const reqStat = Number(disposition.ReqStat);
  const reqReason = trimText(disposition.ReqStatReas);
  const statusRows = await db.read(RequisitionStatuses).where({ ReqStat: reqStat }).limit(1);
  const status = statusRows && statusRows[0];
  if (!status) {
    const error = new Error(`Requisition Status ${reqStat} referenced by Award Disposition ${awardDispositionStatus} is not configured.`);
    error.statusCode = 409;
    throw error;
  }
  let reason = null;
  if (reqReason) {
    const reasonRows = await db.read(RequisitionStatusReasons).where({ ReqStat: reqStat, ReqStatReas: reqReason }).limit(1);
    reason = reasonRows && reasonRows[0];
    if (!reason) {
      const error = new Error(
        `Requisition Status Reason ${reqStat}/${reqReason} referenced by Award Disposition ${awardDispositionStatus} is not configured.`
      );
      error.statusCode = 409;
      throw error;
    }
  }
  return { disposition, status, reason };
}

async function syncRequisitionFromAward(db, award) {
  const { Requisitions } = db.entities;
  if (!award || !award.requisition_ID || !Requisitions || award.awardDispositionStatus == null) return null;
  const mapping = await readRequisitionStatusMapping(db, Number(award.awardDispositionStatus));
  if (!mapping) return null;
  const howFilled = award.howFilled == null || String(award.howFilled).trim() === '' ? null : Number(award.howFilled);
  const payload = {
    status: trimText(mapping.status.ReqStatDesc),
    requisitionStatusCode: Number(mapping.status.ReqStat),
    requisitionStatusReasonCode: trimText(mapping.disposition.ReqStatReas) || null,
    awardDispositionStatus: Number(award.awardDispositionStatus),
    contractSection: trimText(award.contractSection) || null,
    howFilled: Number.isFinite(howFilled) ? howFilled : null,
    otherAgreement: trimText(award.otherAgreement) || null
  };
  await db.update(Requisitions).set(payload).where({ ID: award.requisition_ID });
  return payload;
}

async function ensureMappedActionRequisitionSync(db, bid, selected, awardResult) {
  // A blank ApplicantActionReasons.AwardDispStat means the Bid action does not
  // drive Requisition Status. Preserve null all the way through the option DTO;
  // never coerce a blank mapping to Award Disposition 0.
  if (!selected || selected.awardDispositionStatus == null || selected.awardDispositionStatus === '') return [];

  const mappedDisposition = Number(selected.awardDispositionStatus);
  if (!Number.isFinite(mappedDisposition)) return [];

  const award = awardResult && awardResult.award;
  if (award && award.requisition_ID) {
    await syncRequisitionFromAward(db, award);
    return [award.requisition_ID];
  }

  const { Requisitions, AwardRequisitionAllocations } = db.entities;
  const postingId = bid && bid.posting_ID;
  const requisitionIds = postingId ? await readPostingRequisitionIds(db, postingId) : [];
  if (!requisitionIds.length) {
    const error = new Error('This Action Reason changes Requisition Status, but no linked Requisition could be resolved for the Bid Posting.');
    error.statusCode = 409;
    throw error;
  }

  // Once this Bid has an explicit active allocation, its Requisition-driving
  // actions are scoped to that one Requisition only. This covers legacy rows
  // where the active allocation exists even if AwardOffers.requisition_ID is
  // incomplete.
  if (AwardRequisitionAllocations && bid && bid.ID) {
    const ownAllocationRows = await db.read(AwardRequisitionAllocations)
      .columns('requisition_ID')
      .where({ bid_ID: bid.ID, posting_ID: postingId, status: 'Active', isDeleted: false })
      .limit(1);
    const ownRequisitionId = ownAllocationRows && ownAllocationRows[0] && ownAllocationRows[0].requisition_ID;
    if (ownRequisitionId) {
      const mapping = await readRequisitionStatusMapping(db, mappedDisposition);
      if (!mapping) return [];
      await db.update(Requisitions).set({
        status: trimText(mapping.status.ReqStatDesc),
        requisitionStatusCode: Number(mapping.status.ReqStat),
        requisitionStatusReasonCode: trimText(mapping.disposition.ReqStatReas) || null,
        awardDispositionStatus: mappedDisposition
      }).where({ ID: ownRequisitionId, isDeleted: false });
      return [ownRequisitionId];
    }
  }

  // Before a Bid has been explicitly associated with a Requisition, apply the
  // configured Requisition transition to the Posting's still-unallocated
  // Requisitions. With no allocations this is every linked Requisition. After
  // another Bid consumes a Requisition, unrelated Bids must not change it.
  let targetRequisitionIds = requisitionIds;
  if (AwardRequisitionAllocations) {
    const activeAllocationRows = await db.read(AwardRequisitionAllocations)
      .columns('requisition_ID')
      .where({ posting_ID: postingId, status: 'Active', isDeleted: false });
    const allocated = new Set((activeAllocationRows || []).map((row) => row.requisition_ID).filter(Boolean));
    targetRequisitionIds = requisitionIds.filter((requisitionId) => !allocated.has(requisitionId));
  }

  // A Bid action such as Bypass must remain valid even when every Posting
  // Requisition has already been allocated. In that case there is no remaining
  // Requisition for this unallocated Bid to influence, so record the Bid action
  // without changing an allocated Requisition.
  if (!targetRequisitionIds.length) return [];

  const mapping = await readRequisitionStatusMapping(db, mappedDisposition);
  if (!mapping) return [];
  const payload = {
    status: trimText(mapping.status.ReqStatDesc),
    requisitionStatusCode: Number(mapping.status.ReqStat),
    requisitionStatusReasonCode: trimText(mapping.disposition.ReqStatReas) || null,
    awardDispositionStatus: mappedDisposition
  };
  for (const requisitionId of targetRequisitionIds) {
    await db.update(Requisitions).set(payload).where({ ID: requisitionId, isDeleted: false });
  }
  return targetRequisitionIds;
}

// ─── Award Normalize Input ───────────────────────────────────────────────────

function normalizeAwardInput(data = {}) {
  return {
    awardStatus: trimText(data.awardStatus),
    awardDispositionStatus: data.awardDispositionStatus == null || data.awardDispositionStatus === '' ? null : Number(data.awardDispositionStatus),
    reportDate: data.awardReportDate || data.reportDate || null,
    notes: trimText(data.awardNotes !== undefined ? data.awardNotes : data.notes) || null,
    contractSection: trimText(data.contractSection) || null,
    otherAgreement: trimText(data.otherAgreement) || null,
    howFilled: trimText(data.howFilled) || null,
    event: trimText(data.event) || null,
    eventReason: trimText(data.eventReason) || null,
    payScaleLevel: trimText(data.payScaleLevel) || null,
    payRate: data.payRate == null || data.payRate === '' ? null : Number(data.payRate),
    headquarterCode: trimText(data.headquarterCode) || null,
    offerEmailType: 'WORK',
    offerEmailTo: null,
    awardRequisitionId: trimText(data.awardRequisitionId) || null
  };
}


// ─── Award Requisition Allocation ───────────────────────────────────────────

function buildAwardRequisitionDisplay(requisitionId, positionId, positionTitle) {
  return [requisitionId || 'Requisition', positionId || 'Position not assigned', positionTitle || '']
    .filter(Boolean).join(' — ');
}

async function readActiveAwardAllocation(db, where = {}) {
  const { AwardRequisitionAllocations } = db.entities;
  if (!AwardRequisitionAllocations) return null;
  const filters = Object.assign({ status: 'Active', isDeleted: false }, where);
  const rows = await db.read(AwardRequisitionAllocations)
    .columns('ID', 'award_ID', 'bid_ID', 'posting_ID', 'requisition_ID', 'position_positionId',
      'status', 'allocationLockKey', 'allocatedAt', 'allocatedBy', 'requisitionStatusBefore')
    .where(filters).limit(1);
  return rows && rows[0] ? rows[0] : null;
}

async function readPostingRequisitionIds(db, postingId) {
  const { PostingRequisitions, Postings } = db.entities;
  const linkRows = PostingRequisitions
    ? await db.read(PostingRequisitions).columns('requisition_ID')
        .where({ posting_ID: postingId, isDeleted: false })
    : [];
  const linked = uniqueValues((linkRows || []).map(r => r.requisition_ID));
  if (linked.length > 0) return linked;

  const postingRows = await db.read(Postings).columns('requisition_ID')
    .where({ ID: postingId, isDeleted: false }).limit(1);
  return postingRows && postingRows[0] && postingRows[0].requisition_ID
    ? [postingRows[0].requisition_ID]
    : [];
}

async function loadAvailableAwardRequisitions(db, bidId) {
  const {
    BidSubmissions, AwardRequisitionAllocations, Requisitions,
    RequisitionPositions, Positions, AwardOffers
  } = db.entities;

  const bidRows = await db.read(BidSubmissions)
    .columns('ID', 'posting_ID', 'position_positionId')
    .where({ ID: bidId, isDeleted: false }).limit(1);
  const bid = bidRows && bidRows[0];
  if (!bid) {
    const error = new Error('The selected Bid could not be found.');
    error.statusCode = 404;
    throw error;
  }
  if (!bid.posting_ID) {
    const error = new Error('The selected Bid is not linked to a Posting.');
    error.statusCode = 400;
    throw error;
  }

  const award = AwardOffers ? await readAwardOffer(db, bidId) : null;
  const requisitionIds = await readPostingRequisitionIds(db, bid.posting_ID);
  if (requisitionIds.length === 0) return [];

  const [requisitionRows, fallbackPositionRows, allocationRows] = await Promise.all([
    db.read(Requisitions)
      .columns('ID', 'requisitionId', 'status', 'primaryPosition_positionId', 'isDeleted')
      .where({ ID: { in: requisitionIds }, isDeleted: false }),
    RequisitionPositions
      ? db.read(RequisitionPositions).columns('requisition_ID', 'position_positionId')
          .where({ requisition_ID: { in: requisitionIds } })
      : Promise.resolve([]),
    AwardRequisitionAllocations
      ? db.read(AwardRequisitionAllocations)
          .columns('ID', 'award_ID', 'bid_ID', 'requisition_ID', 'position_positionId', 'allocatedAt', 'allocatedBy')
          .where({ requisition_ID: { in: requisitionIds }, status: 'Active', isDeleted: false })
      : Promise.resolve([])
  ]);

  const fallbackPositionByReq = new Map();
  (fallbackPositionRows || []).forEach(row => {
    if (row.requisition_ID && row.position_positionId && !fallbackPositionByReq.has(row.requisition_ID)) {
      fallbackPositionByReq.set(row.requisition_ID, row.position_positionId);
    }
  });

  const positionIds = uniqueValues((requisitionRows || []).map(row =>
    row.primaryPosition_positionId || fallbackPositionByReq.get(row.ID)
  ));
  const positionRows = positionIds.length && Positions
    ? await db.read(Positions).columns('positionId', 'positionTitle', 'status', 'payScaleLevel', 'hourlyRateMin', 'location_code', 'headquarter_code').where({ positionId: { in: positionIds } })
    : [];
  const positionById = new Map((positionRows || []).map(row => [row.positionId, row]));
  const allocationByReq = new Map((allocationRows || []).map(row => [row.requisition_ID, row]));
  const blockedStatuses = new Set(['Closed', 'Cancelled', 'Rejected']);

  const options = (requisitionRows || []).map(req => {
    const allocation = allocationByReq.get(req.ID);
    const current = Boolean(allocation && award && allocation.award_ID === award.ID);
    const available = !allocation || current;
    const eligible = current || !blockedStatuses.has(trimText(req.status));
    if (!available || !eligible) return null;

    const positionId = req.primaryPosition_positionId || fallbackPositionByReq.get(req.ID) || '';
    const position = positionById.get(positionId) || {};
    return {
      requisitionKey: req.ID,
      requisitionId: req.requisitionId || req.ID,
      positionId,
      positionTitle: position.positionTitle || '',
      positionStatus: position.status || '',
      payScaleLevel: position.payScaleLevel || '',
      payRate: position.hourlyRateMin == null ? null : Number(position.hourlyRateMin),
      displayText: buildAwardRequisitionDisplay(req.requisitionId || req.ID, positionId, position.positionTitle),
      isCurrentAllocation: current,
      isAutoSelected: false
    };
  }).filter(Boolean).sort((a, b) => String(a.requisitionId).localeCompare(String(b.requisitionId)));

  if (options.length === 1) options[0].isAutoSelected = true;
  return options;
}

async function loadAvailableAwardHeadquarters(db, bidId, requisitionId) {
  const { BidSubmissions, Requisitions, RequisitionPositions, RequisitionFlexibleLocations, Positions, Headquarters } = db.entities;
  const bidRows = await db.read(BidSubmissions).columns('ID', 'posting_ID').where({ ID: bidId, isDeleted: false }).limit(1);
  const bid = bidRows && bidRows[0];
  if (!bid) throw Object.assign(new Error('The selected Bid could not be found.'), { statusCode: 404 });
  const postingReqIds = await readPostingRequisitionIds(db, bid.posting_ID);
  if (!requisitionId || !postingReqIds.includes(requisitionId)) {
    throw Object.assign(new Error('The selected Requisition is not linked to this Posting.'), { statusCode: 400 });
  }
  const reqRows = await db.read(Requisitions).columns('ID', 'primaryPosition_positionId').where({ ID: requisitionId, isDeleted: false }).limit(1);
  const req = reqRows && reqRows[0];
  if (!req) throw Object.assign(new Error('The selected Requisition could not be found.'), { statusCode: 404 });
  let positionId = req.primaryPosition_positionId || '';
  if (!positionId && RequisitionPositions) {
    const rows = await db.read(RequisitionPositions).columns('position_positionId').where({ requisition_ID: requisitionId }).limit(1);
    positionId = rows && rows[0] && rows[0].position_positionId || '';
  }
  let position = {};
  if (positionId && Positions) {
    const rows = await db.read(Positions).columns('positionId', 'location_code', 'headquarter_code').where({ positionId }).limit(1);
    position = rows && rows[0] || {};
  }
  const flexibleRows = RequisitionFlexibleLocations
    ? await db.read(RequisitionFlexibleLocations).columns('location_code').where({ requisition_ID: requisitionId })
    : [];
  // Award headquarters resolve against the Headquarters master. The "main" HQ is
  // the position's headquarter_code (NOT the physical location_code); additional
  // HQs come from RequisitionFlexibleLocations (semantically additional HQs).
  const mainCode = trimText(position.headquarter_code);
  const codes = uniqueValues([mainCode, ...(flexibleRows || []).map((row) => row.location_code)]);
  const headquarterRows = codes.length && Headquarters ? await db.read(Headquarters).columns('code', 'description').where({ code: { in: codes } }) : [];
  const descriptionByCode = new Map((headquarterRows || []).map((row) => [row.code, trimText(row.description)]));
  return codes.map((code) => ({
    code,
    description: descriptionByCode.get(code) || '',
    source: code === mainCode ? 'MAIN' : 'ADDITIONAL',
    displayText: code + (descriptionByCode.get(code) ? ' - ' + descriptionByCode.get(code) : '') + (code === mainCode ? ' (Main)' : ' (Additional)')
  }));
}

async function validateAwardEventReason(db, event, eventReason) {
  const { PicklistValues } = db.entities;
  if (!PicklistValues) throw Object.assign(new Error('Award Event configuration is not available.'), { statusCode: 503 });

  const normalize = (value) => trimText(value).toUpperCase();
  const requestedEvent = normalize(event);
  const requestedReason = normalize(eventReason);

  // Read the configured rows by table and normalize locally. This is more robust
  // for legacy SQLite/test data where Boolean values and code casing may differ
  // from the current service representation, while still accepting only active
  // configured picklist entries.
  const eventRows = await db.read(PicklistValues)
    .columns('code', 'isActive')
    .where({ tableName: 'AWARD_EVENT' });
  const configuredEvent = (eventRows || []).find((row) =>
    isTrueFlag(row.isActive) && normalize(row.code) === requestedEvent
  );
  if (!configuredEvent) {
    throw Object.assign(new Error('Select Event from the configured Award Events picklist.'), { statusCode: 400 });
  }

  const reasonRows = await db.read(PicklistValues)
    .columns('code', 'parentCode', 'isActive')
    .where({ tableName: 'AWARD_EVENT_REASON' });
  const matchingReasons = (reasonRows || []).filter((row) =>
    isTrueFlag(row.isActive) && normalize(row.code) === requestedReason
  );
  if (!matchingReasons.length) {
    throw Object.assign(new Error('Select Event Reason from the configured Award Event Reasons picklist.'), { statusCode: 400 });
  }

  // Parent Code is optional for legacy/unscoped reasons. A reason code can also
  // legitimately occur in more than one configured row. Accept the selection if
  // any active row for that code is unscoped or explicitly belongs to the selected
  // Event; do not reject just because a different duplicate row is encountered first.
  const compatibleReason = matchingReasons.find((row) => {
    const parentEvent = normalize(row.parentCode);
    return !parentEvent || parentEvent === requestedEvent;
  });
  if (!compatibleReason) {
    throw Object.assign(new Error('Select an Event Reason configured for the selected Event.'), { statusCode: 400 });
  }
}

async function resolveAwardRequisitionSelection(db, bid, existingAward, requestedRequisitionId) {
  const currentAllocation = existingAward
    ? await readActiveAwardAllocation(db, { award_ID: existingAward.ID })
    : null;
  const options = await loadAvailableAwardRequisitions(db, bid.ID);

  if (currentAllocation) {
    const current = options.find(option => option.requisitionKey === currentAllocation.requisition_ID);
    if (requestedRequisitionId && requestedRequisitionId !== currentAllocation.requisition_ID) {
      const error = new Error('The Award is already allocated to a Requisition and cannot be reassigned. Release the existing Award allocation first.');
      error.statusCode = 400;
      throw error;
    }
    return { selection: current || null, currentAllocation };
  }

  let selection = null;
  if (requestedRequisitionId) {
    selection = options.find(option => option.requisitionKey === requestedRequisitionId) || null;
    if (!selection) {
      const error = new Error('The selected Requisition is no longer available for this Posting. Refresh the Bid and select another available Requisition.');
      error.statusCode = 409;
      throw error;
    }
  } else if (options.length === 1) {
    selection = options[0];
  } else if (options.length === 0) {
    const error = new Error('No unallocated Requisitions remain for this Posting. The Bid cannot be awarded.');
    error.statusCode = 409;
    throw error;
  } else {
    const error = new Error('Select the Requisition that this Award will consume.');
    error.statusCode = 400;
    throw error;
  }

  if (!selection.positionId) {
    const error = new Error(`Requisition ${selection.requisitionId} does not have a Position assigned and cannot be consumed by an Award.`);
    error.statusCode = 400;
    throw error;
  }
  return { selection, currentAllocation: null };
}

async function reconcilePostingAwardStatus(db, postingId, now) {
  const { Postings, AwardRequisitionAllocations } = db.entities;
  if (!postingId || !Postings) return;
  const postingRows = await db.read(Postings).columns('ID', 'status')
    .where({ ID: postingId, isDeleted: false }).limit(1);
  const posting = postingRows && postingRows[0];
  if (!posting || posting.status === 'Cancelled') return;

  const requisitionIds = await readPostingRequisitionIds(db, postingId);
  if (requisitionIds.length === 0) return;
  const activeRows = AwardRequisitionAllocations
    ? await db.read(AwardRequisitionAllocations).columns('requisition_ID')
        .where({ requisition_ID: { in: requisitionIds }, status: 'Active', isDeleted: false })
    : [];
  const consumed = new Set((activeRows || []).map(row => row.requisition_ID));
  const nextStatus = requisitionIds.every(id => consumed.has(id)) ? 'Closed' : 'Active';
  if (posting.status !== nextStatus) {
    await db.update(Postings).set({ status: nextStatus, statusDate: now }).where({ ID: postingId });
  }
}

async function createAwardAllocation(db, award, bid, selection, actor, now) {
  const { AwardRequisitionAllocations, AwardOffers, Requisitions } = db.entities;
  if (!AwardRequisitionAllocations) {
    const error = new Error('Award Requisition allocation is not available on the database service.');
    error.statusCode = 503;
    throw error;
  }

  const reqRows = await db.read(Requisitions).columns('ID', 'requisitionId', 'status')
    .where({ ID: selection.requisitionKey, isDeleted: false }).limit(1);
  const requisition = reqRows && reqRows[0];
  if (!requisition) {
    const error = new Error('The selected Requisition could not be found.');
    error.statusCode = 404;
    throw error;
  }

  const allocationId = uuid();
  const payload = {
    ID: allocationId,
    award_ID: award.ID,
    bid_ID: bid.ID,
    posting_ID: bid.posting_ID,
    requisition_ID: selection.requisitionKey,
    position_positionId: selection.positionId,
    status: 'Active',
    allocationLockKey: `ACTIVE:${selection.requisitionKey}`,
    allocatedAt: now,
    allocatedBy: actor,
    requisitionStatusBefore: requisition.status || 'Open',
    isDeleted: false
  };

  try {
    await db.create(AwardRequisitionAllocations).entries(payload);
  } catch (error) {
    const conflict = new Error(`Requisition ${selection.requisitionId} was allocated by another Award. Refresh the available Requisitions and try again.`);
    conflict.statusCode = 409;
    conflict.cause = error;
    throw conflict;
  }

  await db.update(AwardOffers).set({
      requisition_ID: selection.requisitionKey,
      position_positionId: selection.positionId,
      allocationStatus: 'Active',
      allocatedAt: now,
      allocatedBy: actor,
      allocationReleasedAt: null,
      allocationReleasedBy: null,
      allocationReleaseReason: null
    }).where({ ID: award.ID });
  await reconcilePostingAwardStatus(db, bid.posting_ID, now);

  return Object.assign({}, payload, selection, {
    auditText: `Award allocation: ${selection.requisitionId} -> ${selection.positionId}.`
  });
}

async function releaseAwardAllocation(db, award, actor, now, reason) {
  const { AwardRequisitionAllocations, AwardOffers, Requisitions } = db.entities;
  if (!award || !AwardRequisitionAllocations) return null;
  const allocation = await readActiveAwardAllocation(db, { award_ID: award.ID });
  if (!allocation) return null;

  const releaseReason = trimText(reason) || `Award status changed to ${award.status || 'Released'}`;
  await Promise.all([
    db.update(AwardRequisitionAllocations).set({
      status: 'Released',
      allocationLockKey: `RELEASED:${allocation.ID}`,
      releasedAt: now,
      releasedBy: actor,
      releaseReason
    }).where({ ID: allocation.ID }),
    db.update(AwardOffers).set({
      allocationStatus: 'Released',
      allocationReleasedAt: now,
      allocationReleasedBy: actor,
      allocationReleaseReason: releaseReason
    }).where({ ID: award.ID })
  ]);

  const requisitionRows = await db.read(Requisitions).columns('ID', 'status', 'requisitionId')
    .where({ ID: allocation.requisition_ID }).limit(1);
  const requisition = requisitionRows && requisitionRows[0];
  // Requisition Status is governed by Award Disposition -> Requisition Status/Reason
  // and is synchronized after the Award update. Do not restore an earlier lifecycle
  // status here because that would bypass the configured status mapping.
  await reconcilePostingAwardStatus(db, allocation.posting_ID, now);
  return {
    requisitionId: requisition && requisition.requisitionId || allocation.requisition_ID,
    positionId: allocation.position_positionId,
    auditText: `Award allocation released for ${requisition && requisition.requisitionId || allocation.requisition_ID}.`
  };
}

// ─── Award Upsert ────────────────────────────────────────────────────────────

async function upsertAwardOffer({ db, bid, selected, input, actor, requireExisting = false }) {
  const { AwardOffers, Positions, Employees } = db.entities;
  if (!AwardOffers) {
    const error = new Error('The Award Offer entity is not available on the database service.');
    error.statusCode = 503;
    throw error;
  }

  const existing = await readAwardOffer(db, bid.ID);
  if (requireExisting && !existing) {
    const error = new Error('An Award Offer is not available for the selected Bid.');
    error.statusCode = 400;
    throw error;
  }

  const actionType = selected ? Number(selected.actionType) : null;
  const actionCreatesAward = actionType === 40;
  const actionUpdatesAward = existing && [30, 35, 40, 45, 70].includes(actionType);

  if (!existing && !actionCreatesAward && !requireExisting) {
    return { award: null, bidDisposition: bid.disposition || 'Submitted', allocation: null, allocationAuditText: '' };
  }
  if (selected && !actionCreatesAward && !actionUpdatesAward && !requireExisting) {
    return { award: existing, bidDisposition: bid.disposition || 'Submitted', allocation: null, allocationAuditText: '' };
  }

  const normalizedInput = normalizeAwardInput(input);
  // Requisition consumption is a governed part of the Award action itself.
  // Editing an existing Award Offer must never create a new allocation as a
  // side effect, particularly for a previously released Award.
  const shouldResolveAllocation = actionCreatesAward;
  const allocationResolution = shouldResolveAllocation
    ? await resolveAwardRequisitionSelection(db, bid, existing, normalizedInput.awardRequisitionId)
    : { selection: null, currentAllocation: existing ? await readActiveAwardAllocation(db, { award_ID: existing.ID }) : null };
  const allocationSelection = allocationResolution.selection;
  const currentAllocation = allocationResolution.currentAllocation;

  let position = {};
  let employee = {};
  const awardPositionId = allocationSelection && allocationSelection.positionId
    ? allocationSelection.positionId
    : (currentAllocation && currentAllocation.position_positionId) ||
      (existing && existing.position_positionId) || bid.position_positionId;
  if (awardPositionId && Positions) {
    const rows = await db.read(Positions).columns('positionId', 'payScaleLevel', 'hourlyRateMin', 'location_code', 'headquarter_code')
      .where({ positionId: awardPositionId }).limit(1);
    position = rows && rows[0] ? rows[0] : {};
  }
  if (bid.employee_employeeId && Employees) {
    const rows = await db.read(Employees)
      .columns('employeeId', 'workEmail', 'personalEmail', 'personnelSubArea')
      .where({ employeeId: bid.employee_employeeId }).limit(1);
    employee = rows && rows[0] ? rows[0] : {};
  }
  if (actionCreatesAward && !trimText(employee.personnelSubArea)) {
    const error = new Error('Bidder Personnel Subarea is required to derive Contract Section and How Filled.');
    error.statusCode = 409;
    throw error;
  }
  const activeContractRows = await activeContractRowsForEmployee(db, employee);
  if (actionCreatesAward && !activeContractRows.length) {
    const error = new Error(`No active Contract Section / How Filled mapping is configured for bidder Personnel Subarea ${trimText(employee.personnelSubArea)}.`);
    error.statusCode = 409;
    throw error;
  }
  // Report Date is the only Offer Detail that defaults. All other business fields
  // must be explicitly selected/entered by the user for a new Award.
  if (actionCreatesAward && !normalizedInput.reportDate) normalizedInput.reportDate = awardReportDateLimit(new Date());
  if (normalizedInput.reportDate) validateAwardReportDate(normalizedInput.reportDate, { allowPast: !actionCreatesAward });
  if (actionCreatesAward) {
    const required = [
      ['Contract Section', normalizedInput.contractSection],
      ['Other Agreement', normalizedInput.otherAgreement],
      ['How Filled', normalizedInput.howFilled],
      ['Event', normalizedInput.event],
      ['Event Reason', normalizedInput.eventReason],
      ['Headquarters', normalizedInput.headquarterCode]
    ].filter((entry) => !trimText(entry[1]));
    if (required.length) throw Object.assign(new Error(`Complete all required Award Offer Details before submitting: ${required.map((entry) => entry[0]).join(', ')}.`), { statusCode: 400 });
    if (!trimText(position.payScaleLevel) || position.hourlyRateMin === null || position.hourlyRateMin === undefined) {
      throw Object.assign(new Error('EC-derived Pay Scale Level and Pay Rate are required on the selected Position before the Award can be submitted.'), { statusCode: 409 });
    }
  }
  await validateAwardPicklists(db, normalizedInput, existing || {}, employee);
  const effectiveEvent = normalizedInput.event || trimText(existing && existing.event);
  const effectiveEventReason = normalizedInput.eventReason || trimText(existing && existing.eventReason);
  if (effectiveEvent || effectiveEventReason) await validateAwardEventReason(db, effectiveEvent, effectiveEventReason);

  const existingDisposition = existing ? Number(existing.awardDispositionStatus || 0) : null;

  // The Action Reason configuration is authoritative for Award Disposition when
  // it contains AwardDispStat. A client cannot override a mapped disposition.
  // Conversely, a blank AwardDispStat means this Bid action must not change an
  // existing Award Disposition simply because the Award Offer model is present.
  // Direct Award Offer maintenance (selected === null) may still use the governed
  // Next Available Award Dispositions transition table.
  const dispositionResolution = resolveAwardDispositionForAction({
    selected,
    existingDisposition,
    requestedDisposition: normalizedInput.awardDispositionStatus,
    actionCreatesAward
  });
  const sourceDisposition = dispositionResolution.sourceDisposition;
  const mappedActionDisposition = dispositionResolution.mappedActionDisposition;
  const hasMappedActionDisposition = dispositionResolution.hasMappedActionDisposition;

  if (existingDisposition !== null) {
    await validateAwardDispositionTransition(db, existingDisposition, sourceDisposition, !selected);
  } else {
    const initial = Number(hasMappedActionDisposition ? mappedActionDisposition : sourceDisposition || 0);
    const row = await readAwardDisposition(db, sourceDisposition);
    if (!row) {
      const error = new Error(`Award Status ${sourceDisposition} is not configured in Award Dispositions.`);
      error.statusCode = 400;
      throw error;
    }
    if (sourceDisposition !== initial) {
      await validateAwardDispositionTransition(db, initial, sourceDisposition, !selected);
    }
  }

  const derivedStatus = genericAwardStatusFromSource(actionType, sourceDisposition, existing && existing.status);
  const now = new Date().toISOString();

  // Award and offer communications are always sent to the bidder's work email.
  // Keep the persisted fields for backward compatibility, but never allow a
  // client-provided personal address to control delivery.
  const offerEmailType = 'WORK';
  const derivedEmail = trimText(employee.workEmail);
  const allocationRequisitionId = allocationSelection && allocationSelection.requisitionKey
    ? allocationSelection.requisitionKey
    : (currentAllocation && currentAllocation.requisition_ID) || (existing && existing.requisition_ID) || null;
  const effectiveHeadquarter = normalizedInput.headquarterCode || trimText(existing && existing.headquarter_code);
  if (effectiveHeadquarter && allocationRequisitionId) {
    const allowedHeadquarters = await loadAvailableAwardHeadquarters(db, bid.ID, allocationRequisitionId);
    if (!allowedHeadquarters.some((option) => option.code === effectiveHeadquarter)) {
      throw Object.assign(new Error('Headquarters must be selected from the Requisition main or additional locations.'), { statusCode: 400 });
    }
  }

  const payload = {
    bid_ID: bid.ID,
    employee_employeeId: bid.employee_employeeId || (existing && existing.employee_employeeId) || null,
    position_positionId: awardPositionId || null,
    requisition_ID: allocationRequisitionId,
    status: derivedStatus,
    awardDispositionStatus: Number.isFinite(sourceDisposition) ? sourceDisposition : null,
    bidAction: selected ? selected.actionDescription : (existing && existing.bidAction) || null,
    bidReason: selected ? selected.reasonDescription : (existing && existing.bidReason) || null,
    reportDate: normalizedInput.reportDate !== null ? normalizedInput.reportDate : (existing && existing.reportDate) || null,
    notes: normalizedInput.notes !== null ? normalizedInput.notes : (existing && existing.notes) || null,
    contractSection: normalizedInput.contractSection !== null ? normalizedInput.contractSection : (existing && existing.contractSection) || null,
    otherAgreement: normalizedInput.otherAgreement !== null ? normalizedInput.otherAgreement : (existing && existing.otherAgreement) || null,
    howFilled: normalizedInput.howFilled !== null ? normalizedInput.howFilled : (existing && existing.howFilled) || null,
    event: normalizedInput.event !== null ? normalizedInput.event : (existing && existing.event) || null,
    eventReason: normalizedInput.eventReason !== null ? normalizedInput.eventReason : (existing && existing.eventReason) || null,
    payScaleLevel: trimText(position.payScaleLevel) || (existing && existing.payScaleLevel) || null,
    payRate: position.hourlyRateMin !== null && position.hourlyRateMin !== undefined
      ? Number(position.hourlyRateMin) : (existing && existing.payRate !== undefined ? existing.payRate : null),
    headquarter_code: normalizedInput.headquarterCode !== null ? normalizedInput.headquarterCode : (existing && existing.headquarter_code) || null,
    offerEmailType,
    offerEmailTo: derivedEmail || null,
    changeDateTime: now,
    changedBy: actor || 'anonymous',
    isDeleted: false
  };
  if (allocationSelection && !currentAllocation) {
    Object.assign(payload, {
      allocationStatus: 'Active',
      allocatedAt: now,
      allocatedBy: actor || 'anonymous',
      allocationReleasedAt: null,
      allocationReleasedBy: null,
      allocationReleaseReason: null
    });
  }

  let award;
  let createdNew = false;
  if (existing) {
    await db.update(AwardOffers).set(payload).where({ ID: existing.ID });
    award = Object.assign({}, existing, payload);
  } else {
    const createPayload = Object.assign({
      ID: uuid(),
      awardId: `AWD-${new Date().getUTCFullYear()}-${uuid().slice(0, 8).toUpperCase()}`
    }, payload);
    const created = await db.create(AwardOffers).entries(createPayload);
    award = Object.assign({}, createPayload, Array.isArray(created) ? created[0] : created || {});
    createdNew = true;
  }

  let allocation = currentAllocation;
  let allocationAuditText = '';
  try {
    if (!currentAllocation && allocationSelection) {
      allocation = await createAwardAllocation(db, award, bid, allocationSelection, actor || 'anonymous', now);
      allocationAuditText = allocation.auditText;
      award = Object.assign({}, award, {
        requisition_ID: allocationSelection.requisitionKey,
        position_positionId: allocationSelection.positionId,
        allocationStatus: 'Active',
        allocatedAt: now,
        allocatedBy: actor || 'anonymous'
      });
    }

    if (RELEASE_ALLOCATION_STATUSES.has(derivedStatus)) {
      const released = await releaseAwardAllocation(
        db,
        award,
        actor || 'anonymous',
        now,
        selected ? `${selected.actionDescription}: ${selected.reasonDescription}` : `Award status changed to ${derivedStatus}`
      );
      if (released) {
        allocation = released;
        allocationAuditText = released.auditText;
      }
    }
  } catch (error) {
    if (createdNew) {
      try { await db.delete(AwardOffers).where({ ID: award.ID }); } catch (cleanupError) {
        console.error('[BidAction] Failed to clean up Award Offer after allocation failure:', cleanupError);
      }
    } else if (existing) {
      // A concurrent allocation can fail after the existing Award Offer has
      // been updated. Restore the prior Award state so an unavailable
      // Requisition is never shown as allocated without an allocation record.
      const restorePayload = {};
      Object.keys(payload).forEach((key) => {
        restorePayload[key] = existing[key] === undefined ? null : existing[key];
      });
      try { await db.update(AwardOffers).set(restorePayload).where({ ID: existing.ID }); } catch (cleanupError) {
        console.error('[BidAction] Failed to restore Award Offer after allocation failure:', cleanupError);
      }
    }
    throw error;
  }

  // Action Reason -> Award Disposition -> Requisition Status/Reason is the
  // authoritative transition chain. Requisition award fields are synchronized
  // from the Award Offer so every Requisition Details surface shows the same state.
  if (award && award.requisition_ID) {
    await syncRequisitionFromAward(db, award);
  }

  return {
    award,
    allocation,
    allocationAuditText,
    bidDisposition: bidDispositionForAward(derivedStatus, sourceDisposition, actionType, bid.disposition || 'Submitted')
  };
}

// ─── Load Available Bid Action Options ───────────────────────────────────────

async function loadAvailableBidActionOptions(db, bidId) {
  const {
    BidSubmissions, ApplicantActions, ApplicantActionReasons, NextAvailableActions,
    AwardDispositions, NextAvailableAwardDispositions
  } = db.entities;

  const bidRows = await db.read(BidSubmissions)
    .columns('ID', 'bidEventId', 'posting_ID', 'employee_employeeId', 'position_positionId', 'lastAction_ID', 'lastActionReason_ID', 'disposition', 'bidPriority', 'bidSequence', 'tieBreakCode', 'priorityScenario', 'priorityStatus', 'flagLeaderReview')
    .where({ ID: bidId }).limit(1);
  const bid = bidRows && bidRows[0];
  if (!bid) {
    const error = new Error('The selected Bid could not be found.');
    error.statusCode = 404;
    throw error;
  }

  let currentActionType = '*';
  let currentReasonCode = '*';
  if (bid.lastAction_ID || bid.lastActionReason_ID) {
    if (!bid.lastAction_ID || !bid.lastActionReason_ID) return { bid, options: [] };
    const [actionRows, reasonRows] = await Promise.all([
      db.read(ApplicantActions).where({ ID: bid.lastAction_ID }).limit(1),
      db.read(ApplicantActionReasons).where({ ID: bid.lastActionReason_ID }).limit(1)
    ]);
    const currentAction = actionRows && actionRows[0];
    const currentReason = reasonRows && reasonRows[0];
    if (!currentAction || !currentReason || Number(currentAction.ActionType) !== Number(currentReason.ActionType)) {
      return { bid, options: [] };
    }
    currentActionType = trimText(currentAction.ActionType);
    currentReasonCode = trimText(currentReason.ActionRsn);
  }

  const [nextRows, actionRows, reasonRows, awardDispositionRows, existingAward, nextAwardDispositionRows] = await Promise.all([
    db.read(NextAvailableActions),
    db.read(ApplicantActions),
    db.read(ApplicantActionReasons),
    AwardDispositions ? db.read(AwardDispositions) : Promise.resolve([]),
    readAwardOffer(db, bidId),
    NextAvailableAwardDispositions ? db.read(NextAvailableAwardDispositions) : Promise.resolve([])
  ]);

  const actionByType = new Map(actionRows.map(r => [Number(r.ActionType), r]));
  const reasonByTypeAndCode = new Map();
  reasonRows.forEach(r => {
    const key = Number(r.ActionType) + '|' + trimText(r.ActionRsn);
    if (Number.isFinite(Number(r.ActionType)) && trimText(r.ActionRsn)) {
      reasonByTypeAndCode.set(key, r);
    }
  });
  const awardDescByStatus = new Map((awardDispositionRows || []).map(r => [Number(r.AwardDispStat), trimText(r.AwardDispStatDesc)]));

  const allowedPairs = new Map();
  nextRows
    .filter(r => matchesConfigurationValue(r.ActionType, currentActionType) && matchesConfigurationValue(r.ActionRsn, currentReasonCode))
    .forEach(r => {
      const nextType = Number(r.ActionType_Next);
      const nextReasonCode = trimText(r.ActionRsn_Next);
      const action = actionByType.get(nextType);
      const reason = reasonByTypeAndCode.get(nextType + '|' + nextReasonCode);
      if (!action || !reason) return;

      const pairKey = nextType + '|' + nextReasonCode;
      const candidate = {
        row: r, action, reason, actionType: nextType, reasonCode: nextReasonCode,
        transitionDisplayOrder: Number(r.DisplayOrder || 0),
        specificity: transitionSpecificity(r),
        sourceId: Number(r.ID || 0)
      };
      const existing = allowedPairs.get(pairKey);
      if (!existing ||
          candidate.specificity > existing.specificity ||
          (candidate.specificity === existing.specificity && candidate.transitionDisplayOrder < existing.transitionDisplayOrder) ||
          (candidate.specificity === existing.specificity && candidate.transitionDisplayOrder === existing.transitionDisplayOrder && candidate.sourceId < existing.sourceId)) {
        allowedPairs.set(pairKey, candidate);
      }
    });

  const options = Array.from(allowedPairs.values())
    .filter(p => !(Number(p.actionType) === SHARE_WITH_LEADER_ACTION_TYPE && isTrueFlag(bid.flagLeaderReview)))
    .sort((a, b) => a.actionType - b.actionType || a.transitionDisplayOrder - b.transitionDisplayOrder || a.reasonCode.localeCompare(b.reasonCode))
    .map(p => {
      const configuredDisposition = trimText(p.reason.AwardDispStat);
      const dispStatus = configuredDisposition === '' ? null : Number(configuredDisposition);
      return {
        actionId: Number(p.action.ID),
        actionType: p.actionType,
        actionDescription: trimText(p.action.ActionDesc),
        reasonId: Number(p.reason.ID),
        reasonCode: p.reasonCode,
        reasonDescription: trimText(p.reason.ActionRsnDesc),
        displayOrder: p.transitionDisplayOrder,
        actionDisplayOrder: p.actionType,
        reasonDisplayOrder: p.transitionDisplayOrder,
        commentRequired: trimText(p.reason.CommentRequired).toUpperCase() === 'X',
        awardDispositionStatus: Number.isFinite(dispStatus) ? dispStatus : null,
        awardDispositionDescription: Number.isFinite(dispStatus) ? (awardDescByStatus.get(dispStatus) || '') : ''
      };
    });

  // If an Award already exists, a Bid Action Reason that maps to AwardDispStat
  // is selectable only when the corresponding Award Disposition transition is
  // allowed. Blank mappings remain independent of the Award state machine.
  let governedOptions = options;
  if (existingAward && existingAward.awardDispositionStatus != null) {
    const currentAwardDisposition = Number(existingAward.awardDispositionStatus || 0);
    const allowedAwardDispositions = new Set([currentAwardDisposition]);
    (nextAwardDispositionRows || [])
      .filter((row) => Number(row.CurrentStatus) === currentAwardDisposition && trimText(row.Selectable).toUpperCase() === 'Y')
      .forEach((row) => allowedAwardDispositions.add(Number(row.NextStatus)));
    governedOptions = options.filter((option) =>
      option.awardDispositionStatus == null ||
      allowedAwardDispositions.has(Number(option.awardDispositionStatus))
    );
  }

  let capacityOptions = governedOptions;
  if (governedOptions.some((option) => [30, 40].includes(Number(option.actionType)))) {
    const availableRequisitions = await loadAvailableAwardRequisitions(db, bidId);
    if (!availableRequisitions.length) {
      capacityOptions = governedOptions.filter((option) => ![30, 40].includes(Number(option.actionType)));
    }
  }
  return { bid, options: capacityOptions };
}

// ─── Handler Factories ───────────────────────────────────────────────────────

function onGetOptions(db) {
  return async (req) => {
    const bidId = req.data.bidId;
    if (!bidId) return req.error(400, 'Bid ID is required.');
    const result = await loadAvailableBidActionOptions(db, bidId);
    return result.options;
  };
}

function onGetAwardRequisitions(db) {
  return async (req) => {
    const bidId = req.data.bidId;
    if (!bidId) return req.error(400, 'Bid ID is required.');
    return loadAvailableAwardRequisitions(db, bidId);
  };
}

function onGetAwardHeadquarters(db) {
  return async (req) => {
    const bidId = req.data.bidId;
    const requisitionId = req.data.requisitionId;
    if (!bidId || !requisitionId) return req.error(400, 'Bid ID and Requisition are required.');
    try { return await loadAvailableAwardHeadquarters(db, bidId, requisitionId); }
    catch (error) { return req.error(Number(error.statusCode || 500), error.message); }
  };
}

function onSubmitAction(db) {
  return async (req) => {
    const bidId = req.params[0].ID;
    const actionId = Number(req.data.actionId);
    const reasonId = Number(req.data.reasonId);
    const notes = trimText(req.data.notes);

    if (!Number.isInteger(actionId) || actionId <= 0) return req.error(400, 'A Bid Action is required.');
    if (!Number.isInteger(reasonId) || reasonId <= 0) return req.error(400, 'A Reason is required for the selected Bid Action.');

    const { BidSubmissions, BidActions } = db.entities;
    const available = await loadAvailableBidActionOptions(db, bidId);
    const selected = available.options.find(o => o.actionId === actionId && o.reasonId === reasonId);
    if (!selected) return req.error(400, 'The selected Action and Reason are not available after the Bid current Action and Reason.');
    if (Number(selected.actionType) === 30) {
      const awardCapacity = await loadAvailableAwardRequisitions(db, bidId);
      if (!awardCapacity.length) return req.error(409, 'No unallocated Requisitions remain for this Posting. Another Offer cannot be made.');
    }
    if (selected.commentRequired && !notes) return req.error(400, 'Notes are required for the selected Action Reason.');

    // Sharing a Bid with the Hiring Leader is intentionally non-disruptive to the
    // staffing Action/Reason state machine. It is audited in BidActions and sets a
    // dedicated visibility flag, but it does not replace lastAction/lastActionReason
    // or alter the Bid disposition.
    if (Number(selected.actionType) === SHARE_WITH_LEADER_ACTION_TYPE) {
      const now = new Date().toISOString();
      const actor = trimText(req.user && req.user.id) || 'anonymous';
      await db.create(BidActions).entries({
        ID: uuid(),
        bid_ID: bidId,
        effectiveDate: now.substring(0, 10),
        action_ID: actionId,
        reason_ID: reasonId,
        disposition: available.bid.disposition || 'Submitted',
        notes: notes || 'Bid shared with Hiring Leader for review.',
        actedBy: actor,
        changeDateTime: now
      });
      await db.update(BidSubmissions).set({ flagLeaderReview: true }).where({ ID: bidId });
      const sharedRows = await db.read(BidSubmissions)
        .columns('ID', 'flagLeaderReview', 'disposition')
        .where({ ID: bidId })
        .limit(1);
      if (!sharedRows[0] || !isTrueFlag(sharedRows[0].flagLeaderReview)) {
        return req.error(500, 'The Bid action was recorded but Hiring Leader visibility could not be persisted. Refresh and retry the action.');
      }
      return sharedRows[0];
    }

    const isPriorityOverride = Number(selected.actionType) === 1;
    const overridePriority = normalizePriorityCode(req.data.overridePriority);
    if (isPriorityOverride && !PRIORITY_CODE_PATTERN.test(overridePriority)) {
      return req.error(400, 'Override Priority is required and must be 1 to 3 characters: A-Z or 0-9.');
    }

    const now = new Date().toISOString();
    const actor = trimText(req.user && req.user.id) || 'anonymous';
    const previousPriority = normalizePriorityCode(available.bid.bidPriority) || 'Blank';

    const awardResult = await upsertAwardOffer({ db, bid: available.bid, selected, input: req.data, actor });
    await ensureMappedActionRequisitionSync(db, available.bid, selected, awardResult);
    const newDisposition = bidDispositionForAction(
      selected.actionType,
      awardResult.bidDisposition,
      available.bid.disposition || 'Submitted'
    );
    const priorityAuditText = isPriorityOverride
      ? `Priority Override: ${previousPriority} -> ${overridePriority}. Sequence recalculated for the Posting.`
      : '';
    const actionNotes = [priorityAuditText, awardResult.allocationAuditText, notes].filter(Boolean).join(' ');

    await db.create(BidActions).entries({
      ID: uuid(),
      bid_ID: bidId,
      effectiveDate: now.substring(0, 10),
      action_ID: actionId,
      reason_ID: reasonId,
      disposition: newDisposition,
      notes: actionNotes || null,
      actedBy: actor,
      changeDateTime: now
    });

    const bidUpdate = {
      lastAction_ID: actionId,
      lastActionReason_ID: reasonId,
      lastActionDate: now,
      disposition: newDisposition
    };
    if (awardResult.allocation && awardResult.allocation.positionId) {
      bidUpdate.position_positionId = awardResult.allocation.positionId;
    }
    if (isPriorityOverride) {
      bidUpdate.bidPriority = overridePriority;
      bidUpdate.priorityAssignedAt = now;
      bidUpdate.priorityRun_ID = null;
      bidUpdate.priorityRule_ID = null;
      bidUpdate.priorityStatus = 'Matched';
    }
    await db.update(BidSubmissions).set(bidUpdate).where({ ID: bidId });

    if (isPriorityOverride && available.bid.posting_ID) {
      await resequencePostingBids(db, available.bid.posting_ID);
    }

    // ─── Trigger CPI Requisition (I0287) when How Filled = 15 ────────────────
    const effectiveHowFilled = awardResult.award && awardResult.award.howFilled;
    if (String(effectiveHowFilled) === '15') {
      const cpiResult = await triggerCpiRequisition({
        db,
        bidId,
        award: awardResult.award
      });
      if (!cpiResult.success) {
        return req.error(cpiResult.statusCode || 500, `CPI requisition trigger failed: ${cpiResult.message}`);
      }
    }


    // I0274 is intentionally not triggered on Award action submission. DB-047 moves
    // the EC trigger to the governed AwardFilled transition driven by Report Date.
    const updatedRows = await db.read(BidSubmissions).where({ ID: bidId }).limit(1);
    return updatedRows[0];
  };
}

function onSaveAwardOffer(db) {
  return async (req) => {
    const bidId = req.params[0].ID;
    const { BidSubmissions } = db.entities;

    const bidRows = await db.read(BidSubmissions)
      .columns('ID', 'bidEventId', 'posting_ID', 'employee_employeeId', 'position_positionId', 'disposition')
      .where({ ID: bidId, isDeleted: false }).limit(1);
    const bid = bidRows && bidRows[0];
    if (!bid) return req.error(404, 'The selected Bid could not be found.');

    const actor = trimText(req.user && req.user.id) || 'anonymous';
    const awardResult = await upsertAwardOffer({ db, bid, selected: null, input: req.data, actor, requireExisting: true });

    await db.update(BidSubmissions).set({ disposition: awardResult.bidDisposition }).where({ ID: bidId });

    // ─── Trigger CPI Requisition (I0287) when How Filled = 15 ────────────────
    const effectiveHowFilled = awardResult.award && awardResult.award.howFilled;
    if (String(effectiveHowFilled) === '15') {
      const cpiResult = await triggerCpiRequisition({
        db,
        bidId,
        award: awardResult.award
      });
      if (!cpiResult.success) {
        return req.error(cpiResult.statusCode || 500, `CPI requisition trigger failed: ${cpiResult.message}`);
      }
    }

    const updatedRows = await db.read(BidSubmissions).where({ ID: bidId }).limit(1);
    return updatedRows[0];
  };
}

module.exports = {
  loadAvailableBidActionOptions,
  loadAvailableAwardRequisitions,
  loadAvailableAwardHeadquarters,
  upsertAwardOffer,
  bidDispositionForAward,
  onGetOptions,
  onGetAwardRequisitions,
  onGetAwardHeadquarters,
  onSubmitAction,
  onSaveAwardOffer,
  _test: {
    validateAwardPicklists,
    validateAwardEventReason,
    deriveAwardPicklistDefaults,
    resolveAwardDispositionForAction,
    readRequisitionStatusMapping,
    syncRequisitionFromAward,
    ensureMappedActionRequisitionSync,
    validateAwardDispositionTransition,
    resolveAwardRequisitionSelection,
    buildAwardRequisitionDisplay,
    bidDispositionForAction
  }
};
