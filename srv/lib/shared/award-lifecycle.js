'use strict';

const { triggerCpiPositionUpdate } = require('./cpi-integration');

function trim(value) { return value == null ? '' : String(value).trim(); }

const AWARD_FILLED_DISPOSITION_STATUS = 2;

async function loadAwardFilledMapping(db) {
  const { AwardDispositions, RequisitionStatuses, RequisitionStatusReasons } = db.entities;
  if (!AwardDispositions || !RequisitionStatuses || !RequisitionStatusReasons) {
    throw Object.assign(new Error('Award/Requisition status configuration is not available for AwardFilled processing.'), { statusCode: 503 });
  }
  const dispositionRows = await db.read(AwardDispositions)
    .where({ AwardDispStat: AWARD_FILLED_DISPOSITION_STATUS }).limit(1);
  const disposition = dispositionRows && dispositionRows[0];
  if (!disposition) {
    throw Object.assign(new Error(`Award Disposition ${AWARD_FILLED_DISPOSITION_STATUS} (AwardedFilled) is not configured.`), { statusCode: 409 });
  }
  const reqStat = Number(disposition.ReqStat);
  const reqReason = trim(disposition.ReqStatReas);
  const [statusRows, reasonRows] = await Promise.all([
    db.read(RequisitionStatuses).where({ ReqStat: reqStat }).limit(1),
    db.read(RequisitionStatusReasons).where({ ReqStat: reqStat, ReqStatReas: reqReason }).limit(1)
  ]);
  if (!statusRows[0] || !reasonRows[0]) {
    throw Object.assign(new Error(
      `Award Disposition ${AWARD_FILLED_DISPOSITION_STATUS} must reference a valid Requisition Status/Reason before AwardFilled processing can run.`
    ), { statusCode: 409 });
  }
  return { disposition, status: statusRows[0], reason: reasonRows[0] };
}

async function resolveAwardRequisitionId(db, award) {
  if (award && award.requisition_ID) return award.requisition_ID;
  const { AwardRequisitionAllocations } = db.entities;
  if (!AwardRequisitionAllocations || !award || !award.ID) return null;
  const rows = await db.read(AwardRequisitionAllocations)
    .columns('requisition_ID')
    .where({ award_ID: award.ID, status: 'Active', isDeleted: false })
    .limit(1);
  return rows && rows[0] && rows[0].requisition_ID || null;
}

function toDateOnly(value) {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

function addBusinessDays(value, businessDays) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) throw Object.assign(new Error('A valid base date is required.'), { statusCode: 400 });
  date.setUTCHours(12, 0, 0, 0);
  let remaining = Math.max(0, Number(businessDays || 0));
  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    const day = date.getUTCDay();
    if (day !== 0 && day !== 6) remaining -= 1;
  }
  return date.toISOString().slice(0, 10);
}

function awardReportDateLimit(asOf = new Date()) {
  return addBusinessDays(asOf, 11);
}

function validateAwardReportDate(value, options = {}) {
  const reportDate = toDateOnly(value);
  if (!reportDate) throw Object.assign(new Error('Report Date is required.'), { statusCode: 400 });
  const asOf = options.asOf instanceof Date ? options.asOf : new Date(options.asOf || Date.now());
  const today = toDateOnly(asOf);
  const maximum = awardReportDateLimit(asOf);
  if (!options.allowPast && reportDate < today) {
    throw Object.assign(new Error('Report Date cannot be earlier than today.'), { statusCode: 400 });
  }
  if (reportDate > maximum) {
    throw Object.assign(new Error(`Report Date cannot be later than ${maximum} (11 business days from today).`), { statusCode: 400 });
  }
  return { reportDate, maximum };
}

async function processDueAwardReportDates({ db, asOf = new Date(), simulationMode = false, maxAwards = 500, actor = 'BIDCONNECT_NIGHTLY', correlationIdPrefix = 'AWARD-FILL' }) {
  const {
    AwardOffers, BidSubmissions, Requisitions, NextAvailableAwardDispositions
  } = db.entities;
  if (!AwardOffers) {
    return { found: 0, processed: 0, errors: 0, details: [], message: 'Award Offer entity is not available.' };
  }
  const asOfDate = toDateOnly(asOf);
  const limit = Math.max(1, Math.min(Number(maxAwards || 500), 2000));
  const terminalWithoutFill = new Set(['Declined', 'Rescinded', 'Cancelled', 'Completed']);
  const rows = await db.read(AwardOffers).where({ isDeleted: false });
  const due = (rows || []).filter((award) => {
    const reportDate = toDateOnly(award.reportDate);
    if (!reportDate || reportDate > asOfDate) return false;
    if (trim(award.allocationStatus) !== 'Active') return false;
    if (terminalWithoutFill.has(trim(award.status))) return false;
    if (award.ecTriggeredAt) return false;
    return true;
  }).sort((a, b) => String(a.reportDate || '').localeCompare(String(b.reportDate || '')) || String(a.awardId || '').localeCompare(String(b.awardId || ''))).slice(0, limit);

  if (!due.length) {
    return {
      found: 0, processed: 0, errors: 0, details: [],
      message: simulationMode ? '0 Award(s) would reach AwardFilled.' : '0 Award(s) reached AwardFilled; 0 EC trigger error(s).'
    };
  }

  const fillMapping = await loadAwardFilledMapping(db);
  const transitionRows = NextAvailableAwardDispositions
    ? await db.read(NextAvailableAwardDispositions)
    : [];
  const allowedCurrentDispositions = new Set([AWARD_FILLED_DISPOSITION_STATUS]);
  (transitionRows || []).forEach((row) => {
    if (Number(row.NextStatus) === AWARD_FILLED_DISPOSITION_STATUS && trim(row.Selectable).toUpperCase() === 'Y') {
      allowedCurrentDispositions.add(Number(row.CurrentStatus));
    }
  });

  const details = [];
  let processed = 0;
  let errors = 0;
  for (let index = 0; index < due.length; index += 1) {
    const current = due[index];
    const correlationId = `${correlationIdPrefix}-${trim(current.awardId || current.ID).slice(0, 60)}-${index + 1}`.slice(0, 120);
    const currentDisposition = Number(current.awardDispositionStatus);
    if (!Number.isFinite(currentDisposition) || !allowedCurrentDispositions.has(currentDisposition)) {
      errors += 1;
      details.push({
        awardId: current.awardId || current.ID,
        bidId: current.bid_ID,
        reportDate: current.reportDate,
        status: 'BlockedTransition',
        message: `Award Disposition ${Number.isFinite(currentDisposition) ? currentDisposition : 'blank'} cannot transition to ${AWARD_FILLED_DISPOSITION_STATUS} (AwardedFilled) under Next Available Award Dispositions.`,
        correlationId
      });
      continue;
    }

    const requisitionId = await resolveAwardRequisitionId(db, current);
    if (!requisitionId || !Requisitions) {
      errors += 1;
      details.push({
        awardId: current.awardId || current.ID,
        bidId: current.bid_ID,
        reportDate: current.reportDate,
        status: 'BlockedRequisition',
        message: 'An active allocated Requisition is required before an Award can reach AwardFilled.',
        correlationId
      });
      continue;
    }

    if (simulationMode) {
      details.push({
        awardId: current.awardId || current.ID,
        bidId: current.bid_ID,
        requisitionId,
        reportDate: current.reportDate,
        status: 'WouldAwardFill',
        awardDispositionStatus: AWARD_FILLED_DISPOSITION_STATUS,
        requisitionStatus: Number(fillMapping.status.ReqStat),
        requisitionStatusReason: trim(fillMapping.disposition.ReqStatReas),
        correlationId
      });
      continue;
    }

    const now = new Date().toISOString();
    const award = Object.assign({}, current, {
      requisition_ID: requisitionId,
      status: 'AwardFilled',
      awardDispositionStatus: AWARD_FILLED_DISPOSITION_STATUS,
      changeDateTime: now,
      changedBy: actor,
      ecTriggerStatus: 'PENDING',
      ecCorrelationId: correlationId
    });

    // Keep the configured Award -> Requisition chain synchronized before the EC
    // trigger. If EC fails, the Award remains AwardFilled with an ERROR trigger
    // status and is retried on a later run because ecTriggeredAt is still blank.
    await db.update(AwardOffers).set({
      status: 'AwardFilled',
      awardDispositionStatus: AWARD_FILLED_DISPOSITION_STATUS,
      requisition_ID: requisitionId,
      changeDateTime: now,
      changedBy: actor,
      ecTriggerStatus: 'PENDING',
      ecTriggerMessage: null,
      ecCorrelationId: correlationId
    }).where({ ID: current.ID });

    await db.update(Requisitions).set({
      status: trim(fillMapping.status.ReqStatDesc),
      requisitionStatusCode: Number(fillMapping.status.ReqStat),
      requisitionStatusReasonCode: trim(fillMapping.disposition.ReqStatReas) || null,
      awardDispositionStatus: AWARD_FILLED_DISPOSITION_STATUS
    }).where({ ID: requisitionId, isDeleted: false });

    const result = await triggerCpiPositionUpdate({ db, bidId: current.bid_ID, award });
    if (result.success) {
      processed += 1;
      await db.update(AwardOffers).set({
        ecTriggerStatus: 'SUCCESS', ecTriggeredAt: new Date().toISOString(), ecTriggerMessage: trim(result.message).slice(0, 1000), ecCorrelationId: correlationId
      }).where({ ID: current.ID });
      if (BidSubmissions && current.bid_ID) {
        await db.update(BidSubmissions).set({ disposition: 'Awarded' }).where({ ID: current.bid_ID, isDeleted: false });
      }
      details.push({ awardId: current.awardId || current.ID, bidId: current.bid_ID, requisitionId, reportDate: current.reportDate, status: 'AwardFilled', awardDispositionStatus: AWARD_FILLED_DISPOSITION_STATUS, ecStatus: 'SUCCESS', correlationId });
    } else {
      errors += 1;
      const message = trim(result.message || 'EC Position Update failed.').slice(0, 1000);
      await db.update(AwardOffers).set({ ecTriggerStatus: 'ERROR', ecTriggerMessage: message, ecCorrelationId: correlationId }).where({ ID: current.ID });
      details.push({ awardId: current.awardId || current.ID, bidId: current.bid_ID, requisitionId, reportDate: current.reportDate, status: 'AwardFilled', awardDispositionStatus: AWARD_FILLED_DISPOSITION_STATUS, ecStatus: 'ERROR', message, correlationId });
    }
  }
  return {
    found: due.length,
    processed: simulationMode ? 0 : processed,
    errors,
    details,
    message: simulationMode
      ? `${due.length} Award(s) evaluated for AwardFilled; ${errors} blocked by configuration/allocation.`
      : `${processed} Award(s) reached AwardFilled; ${errors} blocked/EC trigger error(s).`
  };
}

module.exports = { AWARD_FILLED_DISPOSITION_STATUS, addBusinessDays, awardReportDateLimit, validateAwardReportDate, processDueAwardReportDates, toDateOnly, _test: { loadAwardFilledMapping, resolveAwardRequisitionId } };
