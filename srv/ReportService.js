'use strict';

const cds = require('@sap/cds');
const LOG = cds.log('ReportService');
const { getDb } = require('./lib/shared/db');

/**
 * Report Service Implementation
 *
 * All business filtering (disposition codes, action types, status codes) is
 * now handled by pre-joined CDS views in the DB layer. This handler only
 * applies dynamic user filters (union, date range / run date) as OData
 * $filter conditions pushed to the database, then maps results to the
 * frontend entity shape.
 *
 * ESC HowFilled codes: 93, 94, 95, 96, 97, 98
 * IBEW HowFilled code: 10
 * IBEW Contract Sections: 205.13, 18.12, 305
 */
const ESC_HOW_FILLED_CODES = [93, 94, 95, 96, 97, 98];
const IBEW_HOW_FILLED_CODE = 10;
const IBEW_CONTRACT_SECTIONS = ['205.13', '18.12', '305'];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function extractFieldFromWhere(where, fieldName, operator) {
  if (!where || !where.length) return null;
  for (let i = 0; i < where.length; i++) {
    const token = where[i];
    if (token && token.ref && token.ref[0] === fieldName) {
      const op = where[i + 1];
      const val = where[i + 2];
      if (!operator) {
        if (op === '=' && val && val.val !== undefined) return val.val;
      } else {
        if (op === operator && val && val.val !== undefined) return val.val;
      }
    }
    if (token && token.xpr) {
      const val = extractFieldFromWhere(token.xpr, fieldName, operator);
      if (val) return val;
    }
  }
  return null;
}

/**
 * Parse OData filters from the incoming request to extract union and date range.
 */
function parseReportFilters(req) {
  const result = { union: null, startDate: null, endDate: null, runDate: null };

  if (req.data) {
    if (req.data.union) result.union = req.data.union;
    if (req.data.dateFrom) result.startDate = req.data.dateFrom;
    if (req.data.dateTo) result.endDate = req.data.dateTo;
    if (req.data.runDate) result.runDate = req.data.runDate;
  }

  const where = req.query && req.query.SELECT && req.query.SELECT.where;
  if (where) {
    result.union = result.union || extractFieldFromWhere(where, 'union');
    result.startDate = result.startDate || extractFieldFromWhere(where, 'dateFrom')
      || extractFieldFromWhere(where, 'dateFrom', 'ge');
    result.endDate = result.endDate || extractFieldFromWhere(where, 'dateTo')
      || extractFieldFromWhere(where, 'dateTo', 'le');
    result.runDate = result.runDate || extractFieldFromWhere(where, 'runDate');
  }

  return result;
}

/** Strip time portion from timestamp strings for date-only display */
function toDateOnly(value) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

// ─── Service Implementation ──────────────────────────────────────────────────

module.exports = cds.service.impl(async function () {
  const db = await getDb();
  const {
    AwardsReport, WithdrawnReport, NoQualBidderReport, BypassReport, Unions
  } = this.entities;

  // ─── Unions lookup ─────────────────────────────────────────────────────────
  this.on('READ', Unions, async (req) => db.run(req.query));

  // ─── Awards Report ─────────────────────────────────────────────────────────
  // DB View: AwardsReportView (AwardOffers where awardDispositionStatus in 1,2,5)
  // Dynamic filters: union, awardDispositionDate range
  this.on('READ', AwardsReport, async (req) => {
    try {
      const filters = parseReportFilters(req);
      const { AwardsReportView } = db.entities;

      // Build where conditions for the DB view query.
      // awardDispositionDate is a Timestamp; push the date range down using
      // day boundaries so the filter runs in the database, not in memory.
      const conditions = {};
      if (filters.union) conditions.union = filters.union;
      if (filters.startDate) conditions.awardDispositionDate = { '>=': `${filters.startDate}T00:00:00.000Z` };
      if (filters.endDate) {
        conditions.awardDispositionDate = Object.assign(
          conditions.awardDispositionDate || {},
          { '<=': `${filters.endDate}T23:59:59.999Z` }
        );
      }

      const rows = await db.read(AwardsReportView).where(conditions);

      // Map to frontend entity shape
      const results = rows.map(r => ({
        ID: r.ID,
        union: r.union || '',
        unionDescription: r.unionDescription || '',
        dateFrom: filters.startDate || '',
        dateTo: filters.endDate || '',
        awardDispositionDate: toDateOnly(r.awardDispositionDate),
        awardDispositionCode: r.awardDispositionCode,
        awardDispositionDesc: '',
        employeeName: r.employeeName || '',
        employeeId: r.employeeId || '',
        positionTitle: r.positionTitle || '',
        requisitionId: r.requisitionId || '',
        headquarters: r.headquarters || '',
        bidCode: r.bidCode || '',
        contractSection: r.contractSection || '',
        howFilled: r.howFilled || '',
        reportDate: r.reportDate || ''
      }));

      // Resolve disposition descriptions in batch
      const dispCodes = [...new Set(results.map(r => r.awardDispositionCode).filter(Boolean))];
      if (dispCodes.length) {
        const dispositions = await db.read(db.entities.AwardDispositions)
          .where({ AwardDispStat: { in: dispCodes } });
        const dispMap = new Map(dispositions.map(d => [d.AwardDispStat, d.AwardDispStatDesc]));
        results.forEach(r => { r.awardDispositionDesc = dispMap.get(r.awardDispositionCode) || ''; });
      }

      results.$count = results.length;
      return results;
    } catch (error) {
      LOG.error('AwardsReport query failed:', error.message);
      return [];
    }
  });

  // ─── Withdrawn Report ──────────────────────────────────────────────────────
  // DB View: WithdrawnReportView (BidActions where ActionType = 45)
  // Dynamic filters: union, actionDate range
  this.on('READ', WithdrawnReport, async (req) => {
    try {
      const filters = parseReportFilters(req);
      const { WithdrawnReportView } = db.entities;

      // actionDate is a Date; push the range down to the database query.
      const conditions = {};
      if (filters.union) conditions.union = filters.union;
      if (filters.startDate) conditions.actionDate = { '>=': filters.startDate };
      if (filters.endDate) {
        conditions.actionDate = Object.assign(conditions.actionDate || {}, { '<=': filters.endDate });
      }

      const rows = await db.read(WithdrawnReportView).where(conditions);

      // Map to frontend entity shape
      const results = rows.map(r => ({
        ID: r.ID,
        union: r.union || '',
        unionDescription: r.unionDescription || '',
        dateFrom: filters.startDate || '',
        dateTo: filters.endDate || '',
        actionDate: r.actionDate || '',
        employeeName: r.employeeName || '',
        employeeId: r.employeeId || '',
        positionTitle: r.positionTitle || '',
        requisitionId: r.requisitionId || '',
        headquarters: r.headquarters || '',
        bidCode: r.bidCode || '',
        disposition: r.disposition || ''
      }));

      results.$count = results.length;
      return results;
    } catch (error) {
      LOG.error('WithdrawnReport query failed:', error.message);
      return [];
    }
  });

  // ─── No Qual Bidder Report ─────────────────────────────────────────────────
  // DB View: NoQualBidderReportView (AwardOffers where awardDispositionStatus = 30)
  // Dynamic filters: union, awardDispositionDate range
  // Post-filter: ESC (HowFilled in 93-98) or IBEW (HowFilled=10 + ContractSection)
  this.on('READ', NoQualBidderReport, async (req) => {
    try {
      const filters = parseReportFilters(req);
      const { NoQualBidderReportView } = db.entities;

      // awardDispositionDate is a Timestamp; push the date range down using
      // day boundaries. The ESC/IBEW rule (substring match on contractSection)
      // stays in JS since it does not translate cleanly to a DB predicate.
      const conditions = {};
      if (filters.union) conditions.union = filters.union;
      if (filters.startDate) conditions.awardDispositionDate = { '>=': `${filters.startDate}T00:00:00.000Z` };
      if (filters.endDate) {
        conditions.awardDispositionDate = Object.assign(
          conditions.awardDispositionDate || {},
          { '<=': `${filters.endDate}T23:59:59.999Z` }
        );
      }

      const rows = await db.read(NoQualBidderReportView).where(conditions);

      // Apply ESC / IBEW business rule
      let filtered = rows.filter(r => {
        const code = r.howFilledCode || 0;
        const isEsc = ESC_HOW_FILLED_CODES.includes(code);
        const isIbew = code === IBEW_HOW_FILLED_CODE
          && IBEW_CONTRACT_SECTIONS.some(s => (r.contractSection || '').includes(s));
        return isEsc || isIbew;
      });

      // Map to frontend entity shape
      const results = filtered.map(r => {
        const code = r.howFilledCode || 0;
        const priorityScenario = ESC_HOW_FILLED_CODES.includes(code) ? 'ESC' : 'IBEW';
        return {
          ID: r.ID,
          union: r.union || '',
          unionDescription: r.unionDescription || '',
          dateFrom: filters.startDate || '',
          dateTo: filters.endDate || '',
          awardDispositionDate: toDateOnly(r.awardDispositionDate),
          employeeName: r.employeeName || '',
          employeeId: r.employeeId || '',
          positionTitle: r.positionTitle || '',
          requisitionId: r.requisitionId || '',
          headquarters: r.headquarters || '',
          bidCode: r.bidCode || '',
          contractSection: r.contractSection || '',
          howFilled: r.howFilled || '',
          howFilledCode: code,
          priorityScenario
        };
      });

      results.$count = results.length;
      return results;
    } catch (error) {
      LOG.error('NoQualBidderReport query failed:', error.message);
      return [];
    }
  });

  // ─── Bypass Report ─────────────────────────────────────────────────────────
  // DB View: BypassReportView (BidActions where ActionType=10 AND requisitionStatusCode=2)
  // Dynamic filters: union, requisitionStatusDate = runDate
  this.on('READ', BypassReport, async (req) => {
    try {
      const filters = parseReportFilters(req);
      const { BypassReportView } = db.entities;

      // Run date matches a single day. requisitionStatusDate is a Timestamp,
      // so push a day-boundary range down instead of slicing every row in JS.
      const runDateStr = filters.runDate
        ? String(filters.runDate).slice(0, 10)
        : new Date().toISOString().slice(0, 10);

      const conditions = {};
      if (filters.union) conditions.union = filters.union;
      conditions.requisitionStatusDate = {
        '>=': `${runDateStr}T00:00:00.000Z`,
        '<=': `${runDateStr}T23:59:59.999Z`
      };

      const rows = await db.read(BypassReportView).where(conditions);

      // Map to frontend entity shape
      const results = rows.map(r => ({
        ID: r.ID,
        union: r.union || '',
        unionDescription: r.unionDescription || '',
        runDate: runDateStr,
        requisitionId: r.requisitionId || '',
        requisitionStatusDate: toDateOnly(r.requisitionStatusDate),
        positionTitle: r.positionTitle || '',
        headquarters: r.headquarters || '',
        bidCode: r.bidCode || '',
        employeeName: r.employeeName || '',
        employeeId: r.employeeId || '',
        actionDate: r.actionDate || '',
        actionReason: r.actionReason || '',
        bidPriority: r.bidPriority || ''
      }));

      results.$count = results.length;
      return results;
    } catch (error) {
      LOG.error('BypassReport query failed:', error.message);
      return [];
    }
  });
});
