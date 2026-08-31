'use strict';

const cds = require('@sap/cds');
const { SELECT } = cds.ql;
const { uniqueValues, indexBy, toRows, formatEmployeeName, parseLocationCodes, parsePositionIds } = require('../shared/utils');
const { validateLocationCount } = require('../shared/validators');
const { resolveBidCodeForRequisition, onGetEligibleBidCodes } = require('../shared/bid-code-eligibility');
const { replaceFlexibleLocations } = require('./requisition');
const { triggerApprovalWorkflow } = require('../shared/workflow');
const {  trimText } = require('../shared/utils');
const { resolveEmployeeData } = require('../shared/snapshot-resolver');

function normalizeRequisitionLifecycleStatus(row) {
  const status = String(row && row.status || '').trim();
  const approvalStatus = String(row && row.approvalStatus || '').trim();
  // Legacy/test rows may still carry Status=Rejected. The approved business
  // lifecycle uses Approval Status=Rejected while returning the Requisition to Draft.
  if (status.toLowerCase() === 'rejected' && approvalStatus.toLowerCase() === 'rejected') return 'Draft';
  return status;
}

function isInactiveRequisition(row) {
  const status = normalizeRequisitionLifecycleStatus(row).toLowerCase();
  const approvalStatus = String(row && row.approvalStatus || '').trim().toLowerCase();
  return status === 'cancelled' || status === 'closed' || approvalStatus === 'cancelled';
}

function isTrueFlag(value) {
  if (value === true || value === 1) return true;
  const normalized = String(value == null ? '' : value).trim().toLowerCase();
  return normalized === '1' || normalized === '1.0' || normalized === 'true' || normalized === 'x' || normalized === 'y' || normalized === 'yes';
}

const VIRTUAL_POSITION_FIELDS = new Set(['requisitionId', 'requisitionStatus', 'requisitionApprovalStatus', 'managerName', 'incumbentName']);
const NO_MATCH_POSITION = '__BIDCONNECT_NO_MATCH__';
const VIRTUAL_REQUISITION_FIELDS = new Set([
  'managerName', 'requisitionHeaderStatus', 'requisitionStatusDescription',
  'requisitionStatusReasonDescription', 'awardDispositionDescription', 'howFilledDescription',
  'jobLevelDescription'
]);

function cloneQuery(query) {
  return JSON.parse(JSON.stringify(query));
}

function getReferenceName(token) {
  if (!token || !Array.isArray(token.ref) || token.ref.length === 0) return null;
  const last = token.ref[token.ref.length - 1];
  return typeof last === 'string' ? last : last && last.id;
}

function expressionReferencesVirtualField(expression) {
  if (!expression) return false;
  if (Array.isArray(expression)) return expression.some(expressionReferencesVirtualField);
  if (typeof expression !== 'object') return false;
  const refName = getReferenceName(expression);
  if (refName && VIRTUAL_POSITION_FIELDS.has(refName)) return true;
  return Object.values(expression).some(expressionReferencesVirtualField);
}

function currentRequisitionByPosition(requisitions) {
  const current = new Map();
  [...(requisitions || [])]
    .filter((row) => !isInactiveRequisition(row))
    .sort((a, b) => {
      const aChangedAt = String(a.modifiedAt || a.createdAt || '');
      const bChangedAt = String(b.modifiedAt || b.createdAt || '');
      return bChangedAt.localeCompare(aChangedAt);
    })
    .forEach((row) => {
      const positionId = row.primaryPosition_positionId;
      if (positionId && !current.has(positionId)) current.set(positionId, row);
    });
  return current;
}

function resolveFilterOperand(token, row) {
  if (token == null) return null;
  if (Object.prototype.hasOwnProperty.call(token, 'val')) return token.val;
  if (Array.isArray(token.list)) return token.list.map((entry) => resolveFilterOperand(entry, row));
  const refName = getReferenceName(token);
  if (refName) return row[refName];
  if (token.func) {
    const fn = String(token.func).toLowerCase();
    const args = (token.args || []).map((arg) => resolveFilterOperand(arg, row));
    const first = args[0];
    const second = args[1];
    if (fn === 'tolower') return first == null ? null : String(first).toLowerCase();
    if (fn === 'toupper') return first == null ? null : String(first).toUpperCase();
    if (fn === 'trim') return first == null ? null : String(first).trim();
    if (fn === 'contains') return first != null && second != null && String(first).includes(String(second));
    if (fn === 'startswith') return first != null && second != null && String(first).startsWith(String(second));
    if (fn === 'endswith') return first != null && second != null && String(first).endsWith(String(second));
  }
  return null;
}

function filterPredicateMatches(row, leftToken, operator, rightToken, upperToken) {
  const op = String(operator || '').toLowerCase();
  const left = resolveFilterOperand(leftToken, row);
  const right = resolveFilterOperand(rightToken, row);

  if (op === 'is') return right == null ? left == null : left === right;
  if (op === 'is not') return right == null ? left != null : left !== right;
  if (op === 'in') {
    const expected = Array.isArray(right) ? right : [];
    return left != null && expected.some((value) => String(value) === String(left));
  }
  if (op === 'between') {
    const upper = resolveFilterOperand(upperToken, row);
    if (left == null || right == null || upper == null) return false;
    return String(left) >= String(right) && String(left) <= String(upper);
  }
  if (left == null || right == null) return false;

  switch (op) {
    case '=':
    case '==':
    case 'eq':
      return String(left) === String(right);
    case '!=':
    case '<>':
    case 'ne':
      return String(left) !== String(right);
    case '>':
    case 'gt':
      return String(left) > String(right);
    case '>=':
    case 'ge':
      return String(left) >= String(right);
    case '<':
    case 'lt':
      return String(left) < String(right);
    case '<=':
    case 'le':
      return String(left) <= String(right);
    default:
      return false;
  }
}

function positionPredicate(positionIds) {
  const ids = uniqueValues(positionIds);
  if (ids.length === 0) return [{ ref: ['positionId'] }, '=', { val: NO_MATCH_POSITION }];
  if (ids.length === 1) return [{ ref: ['positionId'] }, '=', { val: ids[0] }];
  return [{ ref: ['positionId'] }, 'in', { list: ids.map((id) => ({ val: id })) }];
}

function rewriteVirtualPositionFilters(expression, positionRows) {
  if (!Array.isArray(expression)) return expression;
  const rewritten = [];

  for (let i = 0; i < expression.length; i += 1) {
    const token = expression[i];

    if (token && Array.isArray(token.xpr)) {
      rewritten.push({ ...token, xpr: rewriteVirtualPositionFilters(token.xpr, positionRows) });
      continue;
    }

    const tokenUsesVirtual = expressionReferencesVirtualField(token);
    const operator = expression[i + 1];
    if (tokenUsesVirtual && typeof operator === 'string' && i + 2 < expression.length) {
      const normalizedOperator = operator.toLowerCase();
      const rightToken = expression[i + 2];
      let upperToken = null;
      let skip = 2;
      if (normalizedOperator === 'between' && expression[i + 3] === 'and' && expression[i + 4]) {
        upperToken = expression[i + 4];
        skip = 4;
      }
      const matches = positionRows
        .filter((row) => filterPredicateMatches(row, token, operator, rightToken, upperToken))
        .map((row) => row.positionId);
      rewritten.push(...positionPredicate(matches));
      i += skip;
      continue;
    }

    // Boolean OData functions such as contains(requisitionStatus,'Draft').
    if (tokenUsesVirtual && token && token.func) {
      const matches = positionRows
        .filter((row) => Boolean(resolveFilterOperand(token, row)))
        .map((row) => row.positionId);
      rewritten.push({ xpr: positionPredicate(matches) });
      continue;
    }

    rewritten.push(token);
  }

  return rewritten;
}

async function buildVirtualPositionRows(db) {
  const { Positions, Requisitions } = db.entities;
  const [positions, requisitions] = await Promise.all([
    db.run(SELECT.from(Positions).columns('positionId')),
    db.run(SELECT.from(Requisitions)
      .columns('ID', 'requisitionId', 'status', 'approvalStatus', 'primaryPosition_positionId', 'createdAt', 'modifiedAt')
      .where({ isDeleted: false }))
  ]);
  const currentByPosition = currentRequisitionByPosition(requisitions);
  return positions.map((position) => {
    const current = currentByPosition.get(position.positionId);
    return {
      positionId: position.positionId,
      requisitionId: current ? current.requisitionId || null : null,
      requisitionStatus: current ? normalizeRequisitionLifecycleStatus(current) || null : null,
      requisitionApprovalStatus: current ? current.approvalStatus || null : null
    };
  });
}

function applyLocalOrderAndLimit(result, orderBy, limit, includeCount) {
  if (!Array.isArray(result)) return result;
  const rows = [...result];
  if (Array.isArray(orderBy) && orderBy.length > 0) {
    rows.sort((a, b) => {
      for (const item of orderBy) {
        const field = getReferenceName(item);
        if (!field) continue;
        const av = a[field];
        const bv = b[field];
        const cmp = String(av == null ? '' : av).localeCompare(String(bv == null ? '' : bv), undefined, { numeric: true, sensitivity: 'base' });
        if (cmp !== 0) return item.sort === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  }
  const total = rows.length;
  const offset = limit && limit.offset ? Number(limit.offset.val || 0) : 0;
  const rowCount = limit && limit.rows ? Number(limit.rows.val) : undefined;
  const paged = Number.isFinite(rowCount) ? rows.slice(offset, offset + rowCount) : rows.slice(offset);
  if (includeCount) paged.$count = total;
  return paged;
}

async function prepareEligiblePositionsRead(db, query) {
  const remoteQuery = cloneQuery(query);
  const select = remoteQuery.SELECT || {};
  const originalSelect = query.SELECT || {};

  if (expressionReferencesVirtualField(select.where)) {
    const virtualRows = await buildVirtualPositionRows(db);
    select.where = rewriteVirtualPositionFilters(select.where, virtualRows);
  }

  const hasVirtualOrder = expressionReferencesVirtualField(select.orderBy);
  const localOrderBy = hasVirtualOrder ? cloneQuery(select.orderBy) : null;
  const localLimit = hasVirtualOrder ? cloneQuery(select.limit || null) : null;
  if (hasVirtualOrder) {
    delete select.orderBy;
    delete select.limit;
  }

  return { remoteQuery, localOrderBy, localLimit, includeCount: Boolean(originalSelect.count) };
}

// ─── Requisition ID Generation ───────────────────────────────────────────────

async function generateRequisitionIds(db, count) {
  const { Requisitions } = db.entities;
  const year = new Date().getUTCFullYear();
  const prefix = `REQ-${year}-`;
  const existingRows = await db.run(SELECT.from(Requisitions).columns('requisitionId'));
  const maxSeq = existingRows.reduce((max, row) => {
    const id = String(row.requisitionId || '');
    if (!id.startsWith(prefix)) return max;
    const seq = Number(id.slice(prefix.length));
    return Number.isInteger(seq) ? Math.max(max, seq) : max;
  }, 0);

  return Array.from({ length: count }, (_, i) =>
    `${prefix}${String(maxSeq + i + 1).padStart(3, '0')}`
  );
}

// ─── Enrichment: Eligible Positions ──────────────────────────────────────────

async function enrichEligiblePositions(db, result) {
  const rows = toRows(result);
  const positionIds = uniqueValues(rows.map(r => r.positionId));
  if (positionIds.length === 0) return result;

  const { Positions, JobCodes, Locations, Headquarters, Unions, Employees, Requisitions } = db.entities;

  const positionDetails = await db.run(
    SELECT.from(Positions)
      .columns('positionId', 'jobCode_code', 'location_code', 'headquarter_code', 'union_code', 'manager_employeeId', 'incumbent_employeeId')
      .where({ positionId: { in: positionIds } })
  );
  const positionsById = indexBy(positionDetails, 'positionId');

  const jobCodeIds = uniqueValues(positionDetails.map(r => r.jobCode_code));
  const locationCodes = uniqueValues(positionDetails.map(r => r.location_code));
  const hqCodes = uniqueValues(positionDetails.map(r => r.headquarter_code));
  const unionCodes = uniqueValues(positionDetails.map(r => r.union_code));
  const employeeIds = uniqueValues(positionDetails.flatMap(r => [r.manager_employeeId, r.incumbent_employeeId]));

  const readByKeys = async (entity, key, values, columns) => {
    const keys = uniqueValues(values);
    if (keys.length === 0) return [];
    return db.run(SELECT.from(entity).columns(...columns).where({ [key]: { in: keys } }));
  };

  const [jobCodes, locations, headquarters, unions, employees, requisitions] = await Promise.all([
    readByKeys(JobCodes, 'code', jobCodeIds, ['code', 'description']),
    readByKeys(Locations, 'code', locationCodes, ['code', 'description']),
    readByKeys(Headquarters, 'code', hqCodes, ['code', 'description']),
    readByKeys(Unions, 'code', unionCodes, ['code', 'description']),
    readByKeys(Employees, 'employeeId', employeeIds, ['employeeId', 'legalFirstName', 'legalLastName']),
    db.run(SELECT.from(Requisitions).columns('ID', 'requisitionId', 'status', 'approvalStatus', 'primaryPosition_positionId', 'createdAt', 'modifiedAt')
      .where({ primaryPosition_positionId: { in: positionIds }, isDeleted: false }))
  ]);

  const jobCodesByCode = indexBy(jobCodes, 'code');
  const locationsByCode = indexBy(locations, 'code');
  const hqByCode = indexBy(headquarters, 'code');
  const unionsByCode = indexBy(unions, 'code');
  const employeesById = indexBy(employees, 'employeeId');

  const reqByPosition = currentRequisitionByPosition(requisitions);

  rows.forEach(row => {
    const pos = positionsById.get(row.positionId);
    if (!pos) return;

    const jc = jobCodesByCode.get(pos.jobCode_code);
    const loc = locationsByCode.get(pos.location_code);
    const hq = hqByCode.get(pos.headquarter_code);
    const un = unionsByCode.get(pos.union_code);
    const mgr = employeesById.get(pos.manager_employeeId);
    const inc = employeesById.get(pos.incumbent_employeeId);

    row.jobCodeId = pos.jobCode_code || row.jobCodeId || null;
    row.jobTitle = (jc && jc.description) || row.jobTitle || null;
    row.locationCode = pos.location_code || row.locationCode || null;
    row.locationDescription = (loc && loc.description) || row.locationDescription || null;
    row.headquarterCode = pos.headquarter_code || row.headquarterCode || null;
    row.headquarterName = (hq && hq.description) || row.headquarterName || null;
    row.unionCode = pos.union_code || row.unionCode || null;
    row.unionDescription = (un && un.description) || row.unionDescription || null;
    row.managerName = formatEmployeeName(mgr) || row.managerName || null;
    row.incumbentName = formatEmployeeName(inc) || row.incumbentName || null;

    const req = reqByPosition.get(row.positionId);
    row.requisitionId = req ? req.requisitionId || null : null;
    row.requisitionStatus = req ? normalizeRequisitionLifecycleStatus(req) || null : null;
    row.requisitionApprovalStatus = req?.approvalStatus || null;
    row.requisitionKey = req?.ID || null;
    row.hasRequisition = Boolean(req?.ID);
    row.requisitionUrl = req?.ID ? `#/Requisitions(${req.ID})` : null;
  });

  // ── Count bids flagged for leader review per position/requisition ───────────
  const requisitionIdsForReview = uniqueValues(rows.map(r => r.requisitionKey).filter(Boolean));
  if (requisitionIdsForReview.length > 0) {
    const { BidSubmissions, PostingRequisitions, Postings } = db.entities;
    const postingLinks = BidSubmissions && PostingRequisitions
      ? await db.run(SELECT.from(PostingRequisitions).columns('posting_ID', 'requisition_ID').where({ requisition_ID: { in: requisitionIdsForReview }, isDeleted: false }))
      : [];
    const legacyPostings = BidSubmissions && Postings
      ? await db.run(SELECT.from(Postings).columns('ID', 'requisition_ID').where({ requisition_ID: { in: requisitionIdsForReview }, isDeleted: false }))
      : [];
    const postingToReq = new Map();
    (postingLinks || []).forEach(r => { if (r.posting_ID) postingToReq.set(r.posting_ID, r.requisition_ID); });
    (legacyPostings || []).forEach(r => { if (r.ID) postingToReq.set(r.ID, r.requisition_ID); });
    const allPostingIds = [...postingToReq.keys()];
    let reviewCountByReq = new Map();
    if (allPostingIds.length > 0 && BidSubmissions) {
      const flaggedBids = await db.run(
        SELECT.from(BidSubmissions).columns('posting_ID').where({ posting_ID: { in: allPostingIds }, flagLeaderReview: true, isDeleted: false })
      );
      (flaggedBids || []).forEach(bid => {
        const reqId = postingToReq.get(bid.posting_ID);
        if (reqId) reviewCountByReq.set(reqId, (reviewCountByReq.get(reqId) || 0) + 1);
      });
    }
    rows.forEach(row => {
      row.reviewBiddersCount = row.requisitionKey ? (reviewCountByReq.get(row.requisitionKey) || 0) : 0;
    });
  }

  return result;
}

// ─── Enrichment: Requisitions (Leader view) ──────────────────────────────────

async function enrichRequisitions(db, result) {
  const rows = toRows(result);
  const requisitionIds = uniqueValues(rows.map(r => r.ID));
  if (requisitionIds.length === 0) return result;

  const {
    Requisitions, Positions, Employees, RequisitionStatuses, RequisitionStatusReasons,
    AwardDispositions, HowFilledOptions, JobLevels
  } = db.entities;

  const reqDetails = await db.run(
    SELECT.from(Requisitions)
      .columns(
        'ID', 'requisitionId', 'status', 'approvalStatus', 'primaryPosition_positionId',
        'postingDescription', 'desiredQualifications', 'workSchedule', 'reasonForVacancy_code',
        'requisitionStatusCode', 'requisitionStatusReasonCode', 'awardDispositionStatus', 'howFilled'
      )
      .where({ ID: { in: requisitionIds } })
  );
  const reqById = indexBy(reqDetails, 'ID');
  const [statusRows, statusReasonRows, awardDispositionRows, howFilledRows] = await Promise.all([
    db.run(SELECT.from(RequisitionStatuses).columns('ReqStat', 'ReqStatDesc')),
    db.run(SELECT.from(RequisitionStatusReasons).columns('ReqStat', 'ReqStatReas', 'ReqStatReasDesc')),
    db.run(SELECT.from(AwardDispositions).columns('AwardDispStat', 'AwardDispStatDesc')),
    db.run(SELECT.from(HowFilledOptions).columns('HowFilledCd', 'HowFilledDesc'))
  ]);
  const statusByCode = new Map((statusRows || []).map(status => [Number(status.ReqStat), status.ReqStatDesc || '']));
  const statusReasonByKey = new Map((statusReasonRows || []).map(reason => [
    `${Number(reason.ReqStat)}|${String(reason.ReqStatReas || '')}`,
    reason.ReqStatReasDesc || ''
  ]));
  const awardDispositionByCode = new Map((awardDispositionRows || []).map(disposition => [
    Number(disposition.AwardDispStat), disposition.AwardDispStatDesc || ''
  ]));
  const howFilledByCode = new Map((howFilledRows || []).map(option => [Number(option.HowFilledCd), option.HowFilledDesc || '']));

  const positionIds = uniqueValues(reqDetails.map(r => r.primaryPosition_positionId));
  const positionDetails = positionIds.length > 0
    ? await db.run(SELECT.from(Positions).columns('positionId', 'postingDescription', 'desiredQualifications', 'workSchedule', 'manager_employeeId', 'jobLevel_code').where({ positionId: { in: positionIds } }))
    : [];
  const posById = indexBy(positionDetails, 'positionId');

  const managerIds = uniqueValues(positionDetails.map(r => r.manager_employeeId));
  const managers = managerIds.length > 0
    ? await db.run(SELECT.from(Employees).columns('employeeId', 'legalFirstName', 'legalLastName').where({ employeeId: { in: managerIds } }))
    : [];
  const managersById = indexBy(managers, 'employeeId');

  const jobLevelCodes = uniqueValues(positionDetails.map(r => r.jobLevel_code));
  const jobLevels = jobLevelCodes.length > 0 && JobLevels
    ? await db.run(SELECT.from(JobLevels).columns('code', 'description').where({ code: { in: jobLevelCodes } }))
    : [];
  const jobLevelByCode = indexBy(jobLevels, 'code');

  rows.forEach(row => {
    const req = reqById.get(row.ID);
    if (!req) return;
    const pos = posById.get(req.primaryPosition_positionId);

    row.postingDescription = row.postingDescription || req.postingDescription || (pos && pos.postingDescription) || '';
    row.desiredQualifications = row.desiredQualifications || req.desiredQualifications || (pos && pos.desiredQualifications) || '';
    row.workSchedule = row.workSchedule || req.workSchedule || (pos && pos.workSchedule) || '';
    row.reasonForVacancy_code = row.reasonForVacancy_code || req.reasonForVacancy_code || null;
    row.requisitionId = row.requisitionId || req.requisitionId || null;
    row.status = normalizeRequisitionLifecycleStatus({ status: row.status || req.status, approvalStatus: row.approvalStatus || req.approvalStatus }) || null;
    row.approvalStatus = row.approvalStatus || req.approvalStatus || null;

    const mgr = pos && managersById.get(pos.manager_employeeId);
    const managerName = formatEmployeeName(mgr);
    row.managerName = row.managerName || managerName || null;
    const requisitionStatusCode = Number(req.requisitionStatusCode || 0);
    const requisitionStatusReasonCode = String(req.requisitionStatusReasonCode || '');
    const reasonKey = `${requisitionStatusCode}|${requisitionStatusReasonCode}`;
    const statusReasonDescription = statusReasonByKey.get(reasonKey) || '';
    row.requisitionStatusDescription = statusByCode.get(requisitionStatusCode) || row.status || '';
    row.requisitionStatusReasonDescription = statusReasonDescription;
    row.awardDispositionDescription = awardDispositionByCode.get(Number(req.awardDispositionStatus || 0)) || '';
    row.howFilledDescription = howFilledByCode.get(Number(req.howFilled || 0)) || '';
    row.jobLevelDescription = (pos && pos.jobLevel_code && jobLevelByCode.get(pos.jobLevel_code) && jobLevelByCode.get(pos.jobLevel_code).description) || '';
    row.requisitionHeaderStatus = `Status: ${row.status || '-'} | Approval Status: ${row.approvalStatus || '-'}`;

    if (managerName) {
      row.primaryPosition = row.primaryPosition || {};
      row.primaryPosition.manager = row.primaryPosition.manager || {};
      row.primaryPosition.manager.preferredName = managerName;
    }
  });

  return result;
}

// ─── Handler Factories ───────────────────────────────────────────────────────

function onReadEligiblePositions(db) {
  return async (req) => {
    const plan = await prepareEligiblePositionsRead(db, req.query);
    const result = await db.run(plan.remoteQuery);
    const enriched = await enrichEligiblePositions(db, result);
    if (plan.localOrderBy) {
      return applyLocalOrderAndLimit(enriched, plan.localOrderBy, plan.localLimit, plan.includeCount);
    }
    return enriched;
  };
}

function _requestedRequisitionId(req) {
  const paramId = req && req.params && req.params.find((entry) => entry && entry.ID);
  if (paramId && paramId.ID) return String(paramId.ID);
  const dataId = req && req.data && req.data.ID;
  if (dataId) return String(dataId);
  const where = req && req.query && req.query.SELECT && req.query.SELECT.where;
  return _extractEqualityValue(where, 'ID');
}

function _extractEqualityValue(where, fieldName) {
  if (!Array.isArray(where)) return null;
  for (let i = 0; i < where.length - 2; i++) {
    const left = where[i];
    const op = where[i + 1];
    const right = where[i + 2];
    if (left && Array.isArray(left.ref) && left.ref.includes(fieldName) && op === '=' && right && right.val !== undefined) {
      return String(right.val);
    }
    if (left && Array.isArray(left.xpr)) {
      const nested = _extractEqualityValue(left.xpr, fieldName);
      if (nested) return nested;
    }
  }
  return null;
}

function _remoteRequisitionQuery(db, query, requestedId) {
  const q = cloneQuery(query);
  if (!q.SELECT) return q;
  const sourceRef = q.SELECT.from && q.SELECT.from.ref;
  const firstSegment = Array.isArray(sourceRef) ? sourceRef[0] : null;
  const keyWhere = firstSegment && typeof firstSegment === 'object' && Array.isArray(firstSegment.where)
    ? firstSegment.where
    : null;
  q.SELECT.from = {
    ref: [keyWhere ? { id: db.entities.Requisitions.name, where: keyWhere } : db.entities.Requisitions.name]
  };
  if (Array.isArray(q.SELECT.columns)) {
    q.SELECT.columns = q.SELECT.columns.filter((column) => {
      const name = typeof column === 'string' ? column : getReferenceName(column);
      return !name || !VIRTUAL_REQUISITION_FIELDS.has(name);
    });
  }
  if (Array.isArray(q.SELECT.orderBy)) {
    q.SELECT.orderBy = q.SELECT.orderBy.filter((item) => !VIRTUAL_REQUISITION_FIELDS.has(getReferenceName(item)));
    if (q.SELECT.orderBy.length === 0) delete q.SELECT.orderBy;
  }
  if (requestedId) {
    const idPredicate = [{ ref: ['ID'] }, '=', { val: requestedId }];
    q.SELECT.where = Array.isArray(q.SELECT.where) && q.SELECT.where.length
      ? [{ xpr: q.SELECT.where }, 'and', ...idPredicate]
      : idPredicate;
  }
  return q;
}

function onReadRequisitions(db) {
  return async (req) => {
    const requestedId = _requestedRequisitionId(req);

    // Backward compatibility for any in-memory draft session created before
    // UI-117. New drafts are persisted immediately by onCreateDraftInitWorkspace.
    if (requestedId && _tempDrafts.has(String(requestedId))) {
      const draft = _tempDrafts.get(String(requestedId));
      return {
        ID: requestedId,
        requisitionId: '',
        status: 'Draft',
        approvalStatus: 'Draft',
        jobCode_code: draft.jobCode_code,
        hiringLeader_employeeId: draft.hiringLeader_employeeId,
        primaryPosition_positionId: draft.positionId,
        postingDescription: draft.postingDescription,
        desiredQualifications: draft.desiredQualifications,
        workSchedule: draft.workSchedule,
        bidCode: '',
        reasonForVacancy_code: '',
        isDeleted: false,
        contractSection: '',
        submittedAt: null
      };
    }

    // Rebase the CQN target from LeaderService.Requisitions to the remote
    // BidConnectDataService.Requisitions contract. Forwarding the local target
    // to RemoteService causes 404/"Target cannot be resolved" failures.
    const remoteQuery = _remoteRequisitionQuery(db, req.query, requestedId);
    const result = await db.run(remoteQuery);
    return enrichRequisitions(db, result);
  };
}

/**
 * Extracts a temp- ID from a CDS query WHERE clause.
 * Handles patterns like: { ref: ['ID'] }, '=', { val: 'temp-xxx' }
 */
function _extractTempIdFromWhere(where) {
  if (!where || !Array.isArray(where)) return null;
  for (let i = 0; i < where.length - 2; i++) {
    const left = where[i];
    const op = where[i + 1];
    const right = where[i + 2];
    if (left && Array.isArray(left.ref) && left.ref.includes('ID') &&
        op === '=' &&
        right && right.val && isTempId(String(right.val))) {
      return String(right.val);
    }
  }
  return null;
}

function onReadDraftInitWorkspace() {
  return async (req) => {
    const id = req.data.ID || '00000000-0000-0000-0000-000000000000';
    return { ID: id, positionId: '', requisitionId: '' };
  };
}

// In-memory store for temporary drafts (not yet persisted). The key is a valid
// UUID so it can safely travel through the OData UUID key and Fiori routing.
const _tempDrafts = new Map();

function isTempId(id) {
  return Boolean(id) && _tempDrafts.has(String(id));
}

function onCreateDraftInitWorkspace(db) {
  return async (req) => {
    const { positionId } = req.data;
    if (!positionId) return req.error(400, 'Position ID is required.');

    const { Positions, Requisitions } = db.entities;
    const positions = await db.read(Positions).where({ positionId }).limit(1);
    const position = positions[0];
    if (!position) return req.error(404, `Position not found for ID: ${positionId}`);

    const existingRows = await db.read(Requisitions)
      .columns('ID', 'requisitionId', 'status', 'approvalStatus')
      .where({ primaryPosition_positionId: positionId, isDeleted: false });
    const existing = existingRows.find(row => !isInactiveRequisition(row));
    if (existing) {
      return req.error(409, `Position ${positionId} already has Requisition ${existing.requisitionId || existing.ID}.`);
    }

    // Persist a real Draft immediately. The business rule already requires an
    // unsubmitted Draft to be deleted when Cancel Req is chosen, so an ephemeral
    // "temp" Requisition key adds no value and makes Fiori/OData routing fragile.
    const [requisitionNumber] = await generateRequisitionIds(db, 1);
    const requisitionUuid = cds.utils.uuid();
    await db.create(Requisitions).entries({
      ID: requisitionUuid,
      requisitionId: requisitionNumber,
      status: 'Draft',
      approvalStatus: 'Draft',
      jobCode_code: position.jobCode_code,
      hiringLeader_employeeId: position.manager_employeeId || null,
      primaryPosition_positionId: positionId,
      postingDescription: position.postingDescription || '',
      desiredQualifications: position.desiredQualifications || '',
      workSchedule: position.workSchedule || '',
      isDeleted: false
    });

    const suggestedBidCode = await resolveBidCodeForRequisition(db, requisitionUuid, '');
    if (suggestedBidCode) {
      await db.update(Requisitions).set({ bidCode: suggestedBidCode }).where({ ID: requisitionUuid });
    }

    return { ID: requisitionUuid, positionId, requisitionId: requisitionNumber };
  };
}

function onCreateDraftRequisitions(db) {
  return async (req) => {
    const positionIds = parsePositionIds(req.data.positionIdsCsv);
    const reasonForVacancy = String(req.data.reasonForVacancy || '').trim();
    const workSchedule = String(req.data.workSchedule || '').trim();
    const locationCodes = parseLocationCodes(req.data.flexibleLocationsCsv);

    if (positionIds.length < 2) return req.error(400, 'Select at least two Positions for mass Requisition creation.');
    if (positionIds.length > 100) return req.error(400, 'A maximum of 100 Positions can be processed at one time.');
    if (!reasonForVacancy) return req.error(400, 'Reason for Vacancy is required.');
    if (!workSchedule) return req.error(400, 'Work Schedule is required.');
    validateLocationCount(locationCodes);

    const { Positions, Requisitions, VacancyReasons, Headquarters } = db.entities;

    const [positionRows, existingReqs, vacancyRows, locationRows] = await Promise.all([
      db.run(SELECT.from(Positions).columns('positionId', 'jobCode_code', 'manager_employeeId', 'postingDescription', 'desiredQualifications').where({ positionId: { in: positionIds } })),
      db.run(SELECT.from(Requisitions).columns('ID', 'requisitionId', 'status', 'approvalStatus', 'primaryPosition_positionId').where({ primaryPosition_positionId: { in: positionIds }, isDeleted: false })),
      db.run(SELECT.from(VacancyReasons).columns('code').where({ code: reasonForVacancy })),
      // "Additional Locations" are semantically additional Headquarters — validate against Headquarters.
      locationCodes.length > 0 ? db.run(SELECT.from(Headquarters).columns('code').where({ code: { in: locationCodes } })) : Promise.resolve([])
    ]);

    const posById = indexBy(positionRows, 'positionId');
    const missing = positionIds.filter(id => !posById.has(id));
    if (missing.length > 0) return req.error(404, `Position(s) not found: ${missing.join(', ')}.`);
    const blockingReqs = existingReqs.filter(row => !isInactiveRequisition(row));
    if (blockingReqs.length > 0) {
      const conflicts = blockingReqs.map(r => `${r.primaryPosition_positionId} -> ${r.requisitionId || r.ID}`);
      return req.error(409, `A Requisition already exists for: ${conflicts.join(', ')}.`);
    }
    if (vacancyRows.length !== 1) return req.error(400, `Invalid Reason for Vacancy: ${reasonForVacancy}.`);

    const validLocs = new Set(locationRows.map(r => r.code));
    const invalidLocs = locationCodes.filter(c => !validLocs.has(c));
    if (invalidLocs.length > 0) return req.error(400, `Invalid Additional Headquarters code(s): ${invalidLocs.join(', ')}.`);

    const generatedIds = await generateRequisitionIds(db, positionIds.length);
    const created = [];

    for (let i = 0; i < positionIds.length; i++) {
      const pos = posById.get(positionIds[i]);
      const createdReq = await db.create(Requisitions).entries({
        requisitionId: generatedIds[i],
        status: 'Draft',
        approvalStatus: 'Draft',
        reasonForVacancy_code: reasonForVacancy,
        jobCode_code: pos.jobCode_code,
        hiringLeader_employeeId: pos.manager_employeeId || null,
        primaryPosition_positionId: positionIds[i],
        postingDescription: pos.postingDescription || '',
        desiredQualifications: pos.desiredQualifications || '',
        workSchedule,
        isDeleted: false
      });
      const suggestedBidCode = await resolveBidCodeForRequisition(db, createdReq.ID, '');
      if (suggestedBidCode) {
        await db.update(Requisitions).set({ bidCode: suggestedBidCode }).where({ ID: createdReq.ID });
      }
      created.push({ ID: createdReq.ID, requisitionId: generatedIds[i] });
      await replaceFlexibleLocations(db, createdReq.ID, locationCodes.join(','));
    }

    return {
      success: true,
      message: `${created.length} Draft Requisitions were created successfully.`,
      createdCount: created.length,
      requisitionIdsCsv: created.map(r => r.requisitionId).join(',')
    };
  };
}

// Leader-specific save/sendToApproval (uses LeaderService action path)
function onLeaderSave(db) {
  return async (req) => {
    const requisitionUuid = req.params[0]?.ID;
    if (!requisitionUuid) return req.error(400, 'Requisition ID is missing.');

    const { Requisitions } = db.entities;
    const { reasonForVacancy, postingDescription, desiredQualifications, flexibleLocationsCsv, workSchedule, bidCode } = req.data;
    const locationCodes = parseLocationCodes(flexibleLocationsCsv);
    validateLocationCount(locationCodes);

    // Temp draft — first time persisting to DB
    if (isTempId(requisitionUuid)) {
      const draft = _tempDrafts.get(String(requisitionUuid));
      if (!draft) return req.error(404, 'Draft session expired. Please create the requisition again.');

      const [generatedId] = await generateRequisitionIds(db, 1);
      const created = await db.create(Requisitions).entries({
        requisitionId: generatedId,
        status: 'Draft',
        approvalStatus: 'Draft',
        reasonForVacancy_code: reasonForVacancy || undefined,
        jobCode_code: draft.jobCode_code,
        hiringLeader_employeeId: draft.hiringLeader_employeeId,
        primaryPosition_positionId: draft.positionId,
        postingDescription: postingDescription || draft.postingDescription || '',
        desiredQualifications: desiredQualifications || draft.desiredQualifications || '',
        workSchedule: workSchedule || draft.workSchedule || '',
        bidCode: await resolveBidCodeForRequisition(db, null, typeof bidCode === 'string' ? bidCode : ''),
        isDeleted: false
      });

      // Update bid code with real ID now that we have one
      const suggestedBidCode = await resolveBidCodeForRequisition(db, created.ID, typeof bidCode === 'string' ? bidCode : '');
      if (suggestedBidCode) {
        await db.update(Requisitions).set({ bidCode: suggestedBidCode }).where({ ID: created.ID });
      }

      await replaceFlexibleLocations(db, created.ID, locationCodes.join(','));
      _tempDrafts.delete(String(requisitionUuid));

      return { success: true, message: `Requisition ${generatedId} has been saved successfully.`, requisitionKey: created.ID };
    }

    // Existing requisition — normal update
    const reqRows = await db.read(Requisitions).columns('requisitionId').where({ ID: requisitionUuid }).limit(1);
    const requisitionNumber = reqRows[0]?.requisitionId || requisitionUuid;

    await db.update(Requisitions).set({
      status: 'Draft', approvalStatus: 'Draft',
      reasonForVacancy_code: reasonForVacancy || undefined,
      postingDescription: postingDescription || '',
      desiredQualifications: desiredQualifications || '',
      workSchedule: workSchedule || '',
      bidCode: await resolveBidCodeForRequisition(db, requisitionUuid, typeof bidCode === 'string' ? bidCode : '')
    }).where({ ID: requisitionUuid });

    await replaceFlexibleLocations(db, requisitionUuid, locationCodes.join(','));
    return { success: true, message: `Requisition ${requisitionNumber} has been saved successfully.` };
  };
}

function onLeaderSendToApproval(db) {
  return async (req) => {
    const requisitionUuid = req.params[0]?.ID;
    if (!requisitionUuid) return req.error(400, 'Requisition ID is missing.');

    const { Requisitions, Employees } = db.entities;
    const { reasonForVacancy, postingDescription, desiredQualifications, flexibleLocationsCsv, workSchedule, bidCode } = req.data;
    const locationCodes = parseLocationCodes(flexibleLocationsCsv);
    validateLocationCount(locationCodes);

    let realId = requisitionUuid;
    let requisitionNumber;
    const wasTempDraft = isTempId(requisitionUuid);

    // Temp draft — first time persisting to DB
    if (wasTempDraft) {
      const draft = _tempDrafts.get(String(requisitionUuid));
      if (!draft) return req.error(404, 'Draft session expired. Please create the requisition again.');

      const [generatedId] = await generateRequisitionIds(db, 1);
      const created = await db.create(Requisitions).entries({
        requisitionId: generatedId,
        status: 'Draft',
        approvalStatus: 'Draft',
        reasonForVacancy_code: reasonForVacancy || undefined,
        jobCode_code: draft.jobCode_code,
        hiringLeader_employeeId: draft.hiringLeader_employeeId,
        primaryPosition_positionId: draft.positionId,
        postingDescription: postingDescription || draft.postingDescription || '',
        desiredQualifications: desiredQualifications || draft.desiredQualifications || '',
        workSchedule: workSchedule || draft.workSchedule || '',
        bidCode: '',
        isDeleted: false
      });

      realId = created.ID;
      requisitionNumber = generatedId;
      await replaceFlexibleLocations(db, realId, locationCodes.join(','));
      _tempDrafts.delete(String(requisitionUuid));
    } else {
      const reqRows = await db.read(Requisitions).columns('requisitionId').where({ ID: requisitionUuid }).limit(1);
      requisitionNumber = reqRows[0]?.requisitionId || requisitionUuid;
    }

    // Resolve approver
    const currentUser = req.user.id;
    const supervisorEmployeeId = await db.read(Employees).columns('supervisor_employeeId').where({ workEmail: currentUser }).limit(1);
    if (!supervisorEmployeeId[0]) return req.error(400, 'Employee record not found for user: ' + currentUser);

    const approverEmployeeId = supervisorEmployeeId[0].supervisor_employeeId;
    const supervisorEmail = await db.read(Employees).columns('workEmail').where({ employeeId: approverEmployeeId }).limit(1);
    if (!supervisorEmail[0]) return req.error(400, 'Approver employee record not found.');

    const aApprovers = [supervisorEmail[0].workEmail];

    // Trigger SBPA approval workflow
    const workflowResult = await triggerApprovalWorkflow({
      requisitionId: realId,
      approvers: aApprovers,
      submittedBy: trimText(req.user && req.user.id)
    });

    if (!workflowResult.success) {
      return {
        success: false,
        message: `The approval workflow could not be triggered: ${workflowResult.message || 'Unknown error'}`
      };
    }

    await db.update(Requisitions).set({
      status: 'Submitted', approvalStatus: 'Pending',
      reasonForVacancy_code: reasonForVacancy || undefined,
      postingDescription: postingDescription || '',
      desiredQualifications: desiredQualifications || '',
      workSchedule: workSchedule || '',
      bidCode: await resolveBidCodeForRequisition(db, realId, typeof bidCode === 'string' ? bidCode : ''),
      submittedAt: new Date().toISOString()
    }).where({ ID: realId });

    if (!wasTempDraft) {
      await replaceFlexibleLocations(db, realId, locationCodes.join(','));
    }

    return { success: true, message: `Requisition ${requisitionNumber} has been sent for approval successfully.`, requisitionKey: realId };
  };
}

function onLeaderDiscard(db) {
  return async (req) => {
    const requisitionUuid = req.params[0]?.ID;
    if (!requisitionUuid) return req.error(400, 'Requisition ID is missing.');

    // Temp draft — nothing in DB, just clean up memory
    if (isTempId(requisitionUuid)) {
      _tempDrafts.delete(String(requisitionUuid));
      return { success: true, message: 'Draft requisition discarded.' };
    }

    const { Requisitions } = db.entities;
    const rows = await db.read(Requisitions).columns('ID', 'status', 'approvalStatus').where({ ID: requisitionUuid }).limit(1);
    const requisition = rows[0];
    if (!requisition) return { success: true, message: 'Draft requisition was already discarded.' };
    if (requisition.status !== 'Draft') {
      return req.error(409, 'Only a Draft Requisition can be discarded from Create Requisitions.');
    }

    await replaceFlexibleLocations(db, requisitionUuid, '');
    await db.delete(Requisitions).where({ ID: requisitionUuid });
    return { success: true, message: 'Draft requisition discarded.' };
  };
}

// ─── Leader Review Bids ──────────────────────────────────────────────────────

function onReadLeaderReviewBids(db) {
  return async (req) => {
    const where = req.query && req.query.SELECT && req.query.SELECT.where;
    const requisitionId = _extractFilterValue(where, 'requisition_ID');

    if (!requisitionId || isTempId(requisitionId)) return [];

    const {
      PostingRequisitions, Postings, BidSubmissions, Employees, JobCodes, Locations,
      ResumeAttachments, ApplicantActions, ApplicantActionReasons, BidActions
    } = db.entities;

    // One Requisition can have historical Posting links. Return every currently
    // shared Bid across those links so Leader review remains complete.
    // DB-046 deliberately uses direct SQLite test-data loading and older local
    // databases can represent Boolean fields as true/false, 1/0, or 1.0/0.0
    // text. Do not push isDeleted=false into these reads because a strict
    // database comparison can hide otherwise valid Posting/Requisition links.
    // Read the small scoped sets and normalize Boolean semantics locally.
    const [postingLinkRows, legacyPostingRows] = await Promise.all([
      db.read(PostingRequisitions)
        .columns('posting_ID', 'isDeleted')
        .where({ requisition_ID: requisitionId }),
      db.read(Postings)
        .columns('ID', 'isDeleted')
        .where({ requisition_ID: requisitionId })
    ]);
    const postingLinks = (postingLinkRows || []).filter(row => !isTrueFlag(row.isDeleted));
    const legacyPostings = (legacyPostingRows || []).filter(row => !isTrueFlag(row.isDeleted));
    const postingIds = uniqueValues([
      ...postingLinks.map(row => row.posting_ID),
      ...legacyPostings.map(row => row.ID)
    ]);
    if (postingIds.length === 0) return [];

    const postingBidRows = await db.read(BidSubmissions)
      .columns(
        'ID', 'posting_ID', 'employee_employeeId', 'resumeFileName',
        'submissionDateTime', 'disposition',
        'flagLeaderReview', 'isDeleted'
      )
      .where({ posting_ID: { in: postingIds } });
    const postingBids = (postingBidRows || []).filter(bid => !isTrueFlag(bid.isDeleted));
    if (postingBids.length === 0) return [];

    // The 910/SHR action is the authoritative audit that Staffing explicitly
    // shared a Bid. flagLeaderReview remains a fast denormalized marker, but
    // action history is accepted as a fallback so an already-audited Share is
    // never hidden by an older Boolean representation/persistence mismatch.
    const postingBidIds = uniqueValues(postingBids.map(bid => bid.ID));
    const shareActionRows = ApplicantActions
      ? await db.read(ApplicantActions).columns('ID', 'ActionType').where({ ActionType: 910 }).limit(1)
      : [];
    const shareAction = shareActionRows && shareActionRows[0];
    const sharedByAction = new Set();
    if (shareAction && BidActions && postingBidIds.length > 0) {
      const shareHistory = await db.read(BidActions)
        .columns('bid_ID')
        .where({ bid_ID: { in: postingBidIds }, action_ID: Number(shareAction.ID) });
      (shareHistory || []).forEach(row => {
        if (row.bid_ID) sharedByAction.add(String(row.bid_ID));
      });
    }

    const bids = postingBids.filter(bid =>
      isTrueFlag(bid.flagLeaderReview) || sharedByAction.has(String(bid.ID))
    );
    if (bids.length === 0) return [];

    const bidIds = uniqueValues(bids.map(b => b.ID));
    const employeeIds = uniqueValues(bids.map(b => b.employee_employeeId));
    const employees = employeeIds.length > 0
      ? await db.read(Employees)
          .columns('employeeId', 'legalFirstName', 'legalLastName', 'currentJobCode_code', 'headquarter_code')
          .where({ employeeId: { in: employeeIds } })
      : [];
    const empById = indexBy(employees, 'employeeId');

    const jobCodes = uniqueValues(employees.map(e => e.currentJobCode_code));
    const hqCodes = uniqueValues(employees.map(e => e.headquarter_code));
    const [jobRows, hqRows, postingRows, resumeRows, feedbackActionRows] = await Promise.all([
      jobCodes.length > 0 ? db.read(JobCodes).columns('code', 'description').where({ code: { in: jobCodes } }) : [],
      hqCodes.length > 0 ? db.read(Locations).columns('code', 'description').where({ code: { in: hqCodes } }) : [],
      db.read(Postings).columns('ID', 'postingId', 'status').where({ ID: { in: postingIds } }),
      ResumeAttachments && bidIds.length > 0
        ? db.read(ResumeAttachments).columns('bid_ID', 'fileName', 'storagePath').where({ bid_ID: { in: bidIds } })
        : Promise.resolve([]),
      ApplicantActions ? db.read(ApplicantActions).columns('ID', 'ActionType').where({ ActionType: 920 }).limit(1) : Promise.resolve([])
    ]);

    const jobByCode = indexBy(jobRows, 'code');
    const hqByCode = indexBy(hqRows, 'code');
    const postingById = indexBy(postingRows, 'ID');
    const resumeByBid = new Map();
    (resumeRows || []).forEach(row => {
      resumeByBid.set(row.bid_ID, row);
    });

    const feedbackAction = feedbackActionRows && feedbackActionRows[0];
    const feedbackByBid = new Map();
    if (feedbackAction && BidActions && ApplicantActionReasons) {
      const feedbackReasons = await db.read(ApplicantActionReasons)
        .columns('ID', 'ActionRsn', 'ActionRsnDesc')
        .where({ ActionType: 920 });
      const reasonById = new Map((feedbackReasons || []).map(row => [Number(row.ID), row]));
      const feedbackRows = await db.read(BidActions)
        .columns('ID', 'bid_ID', 'reason_ID', 'changeDateTime')
        .where({ bid_ID: { in: bidIds }, action_ID: Number(feedbackAction.ID) });
      (feedbackRows || []).forEach(row => {
        const previous = feedbackByBid.get(row.bid_ID);
        const stamp = String(row.changeDateTime || '');
        const previousStamp = previous ? String(previous.changeDateTime || '') : '';
        if (!previous || stamp >= previousStamp) {
          const reason = reasonById.get(Number(row.reason_ID));
          feedbackByBid.set(row.bid_ID, { ...row, label: reason ? reason.ActionRsnDesc || reason.ActionRsn : '' });
        }
      });
    }

    // Snapshot-first: for bids on a Closed posting, prefer the bidder's frozen
    // EmployeeSnapshot (name / current job / HQ as of close). Full fallback to
    // the live batch-read employee when no snapshot exists.
    const snapshotEmpByBid = new Map();
    for (const bid of bids) {
      const posting = postingById.get(bid.posting_ID);
      if (posting && posting.status === 'Closed') {
        const resolved = await resolveEmployeeData(db, bid, posting);
        if (resolved && resolved.source === 'SNAPSHOT') {
          snapshotEmpByBid.set(bid.ID, resolved.employee);
        }
      }
    }

    return bids.map(bid => {
      const snapEmp = snapshotEmpByBid.get(bid.ID);
      const emp = snapEmp || empById.get(bid.employee_employeeId);
      const name = emp ? [emp.legalFirstName, emp.legalLastName].filter(Boolean).join(' ').trim() : '';
      const jobCode = emp && emp.currentJobCode_code;
      const hqCode = emp && emp.headquarter_code;
      const job = jobCode && jobByCode.get(jobCode);
      const hq = hqCode && hqByCode.get(hqCode);
      const posting = postingById.get(bid.posting_ID);
      const resume = resumeByBid.get(bid.ID);
      const feedback = feedbackByBid.get(bid.ID);

      return {
        ID: bid.ID,
        requisition_ID: requisitionId,
        postingId: posting ? posting.postingId || '' : '',
        bidderName: name,
        employeeId: bid.employee_employeeId || '',
        jobTitle: job ? job.description : (jobCode || ''),
        headquarters: hq ? hq.description : (hqCode || ''),
        submissionDateTime: bid.submissionDateTime || null,
        resumeFileName: (resume && resume.fileName) || bid.resumeFileName || '',
        resumeUrl: (resume && resume.storagePath) || '',
        leaderFeedback: feedback ? feedback.label || '' : ''
      };
    });
  };
}


async function isBidSharedForLeaderReview(db, bidId, flagLeaderReview) {
  if (isTrueFlag(flagLeaderReview)) return true;
  const { ApplicantActions, BidActions } = db.entities;
  if (!ApplicantActions || !BidActions || !bidId) return false;
  const shareActionRows = await db.read(ApplicantActions)
    .columns('ID', 'ActionType')
    .where({ ActionType: 910 })
    .limit(1);
  const shareAction = shareActionRows && shareActionRows[0];
  if (!shareAction) return false;
  const shareHistory = await db.read(BidActions)
    .columns('ID')
    .where({ bid_ID: bidId, action_ID: Number(shareAction.ID) })
    .limit(1);
  return Boolean(shareHistory && shareHistory[0]);
}

function binaryContentToBase64(content) {
  if (content == null || content === '') return '';
  if (Buffer.isBuffer(content)) return content.toString('base64');
  if (content instanceof Uint8Array) return Buffer.from(content).toString('base64');
  if (typeof content === 'object' && content.type === 'Buffer' && Array.isArray(content.data)) {
    return Buffer.from(content.data).toString('base64');
  }
  const text = String(content);
  if (text.startsWith('data:')) {
    const comma = text.indexOf(',');
    return comma >= 0 ? text.slice(comma + 1) : '';
  }
  return text;
}

function pdfEscape(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function createGeneratedTestResumeBase64(lines) {
  const contentLines = (lines || []).filter(Boolean).slice(0, 20);
  let y = 720;
  const commands = ['BT', '/F1 12 Tf'];
  for (const line of contentLines) {
    commands.push(`1 0 0 1 72 ${y} Tm (${pdfEscape(line)}) Tj`);
    y -= 20;
  }
  commands.push('ET');
  const stream = commands.join('\n') + '\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj, index) => {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  offsets.slice(1).forEach(offset => {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8').toString('base64');
}

function onGetLeaderReviewResume(db) {
  return async (req) => {
    const bidId = req.data.bidId;
    if (!bidId) return req.error(400, 'Bid ID is required.');

    const { BidSubmissions, ResumeAttachments, Employees } = db.entities;
    const bidRows = await db.read(BidSubmissions)
      .columns('ID', 'employee_employeeId', 'resumeFileName', 'flagLeaderReview', 'isDeleted')
      .where({ ID: bidId })
      .limit(1);
    const bid = bidRows && bidRows[0];
    if (!bid || isTrueFlag(bid.isDeleted)) return req.error(404, 'The selected Bid could not be found.');
    if (!(await isBidSharedForLeaderReview(db, bidId, bid.flagLeaderReview))) {
      return req.error(409, 'This Bid has not been shared for Hiring Leader review.');
    }

    const resumeRows = ResumeAttachments
      ? await db.read(ResumeAttachments)
          .columns('fileName', 'mediaType', 'content', 'storagePath')
          .where({ bid_ID: bidId })
          .limit(1)
      : [];
    const resume = resumeRows && resumeRows[0];
    const fileName = trimText(resume && resume.fileName) || trimText(bid.resumeFileName);
    if (!fileName) return req.error(404, 'No resume is attached to this Bid.');

    const mediaType = trimText(resume && resume.mediaType) ||
      (fileName.toLowerCase().endsWith('.docx')
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/pdf');
    const contentBase64 = binaryContentToBase64(resume && resume.content);
    if (contentBase64) {
      return { fileName, mediaType, contentBase64, url: '' };
    }

    const storagePath = trimText(resume && resume.storagePath);

    // If storagePath is an OpenText objectId (numeric), download from xECM
    if (storagePath && /^\d+$/.test(storagePath)) {
      try {
        const { downloadDocument } = require('../shared/document-store');
        const result = await downloadDocument(storagePath);
        if (result.success && result.content) {
          return { fileName, mediaType: result.contentType || mediaType, contentBase64: result.content.toString('base64'), url: '' };
        }
      } catch (dlError) {
        console.error('[LeaderService] OpenText download failed for leader review:', dlError.message);
      }
      return req.error(500, 'Failed to retrieve resume from document storage.');
    }

    if (/^https?:\/\//i.test(storagePath)) {
      return { fileName, mediaType, contentBase64: '', url: storagePath };
    }

    // DB-046 creates metadata-only test resumes under /test-resumes. Keep the
    // production path honest while still providing a downloadable artifact for
    // controlled BAS test data without changing persisted configuration/data.
    if (storagePath.startsWith('/test-resumes/')) {
      let employeeName = bid.employee_employeeId || 'Test Candidate';
      if (Employees && bid.employee_employeeId) {
        const employeeRows = await db.read(Employees)
          .columns('legalFirstName', 'legalLastName')
          .where({ employeeId: bid.employee_employeeId })
          .limit(1);
        const employee = employeeRows && employeeRows[0];
        const legalName = employee ? [employee.legalFirstName, employee.legalLastName].filter(Boolean).join(' ').trim() : '';
        employeeName = legalName || employeeName;
      }
      return {
        fileName,
        mediaType: 'application/pdf',
        contentBase64: createGeneratedTestResumeBase64([
          'BidConnect Generated Test Resume',
          `Candidate: ${employeeName}`,
          `Employee ID: ${bid.employee_employeeId || ''}`,
          `Source file: ${fileName}`,
          'This PDF is generated only for controlled DB-046 BAS test data.'
        ]),
        url: ''
      };
    }

    return req.error(404, 'Resume content is not available for download.');
  };
}

function onSubmitBidFeedback(db) {
  return async (req) => {
    const bidId = req.data.bidId;
    if (!bidId) return req.error(400, 'Bid ID is required.');
    if (req.data.interested !== true && req.data.interested !== false) {
      return req.error(400, 'Hiring Leader feedback must be Interested or Not Interested.');
    }

    const feedback = req.data.interested === true ? 'Interested' : 'Not Interested';
    const reasonCode = req.data.interested === true ? 'INT' : 'NINT';
    const { BidSubmissions, ApplicantActions, ApplicantActionReasons, BidActions } = db.entities;

    const bidRows = await db.read(BidSubmissions)
      .columns('ID', 'disposition', 'flagLeaderReview', 'isDeleted')
      .where({ ID: bidId })
      .limit(1);
    const bid = bidRows && bidRows[0];
    if (!bid || isTrueFlag(bid.isDeleted)) return req.error(404, 'The selected Bid could not be found.');

    if (!(await isBidSharedForLeaderReview(db, bidId, bid.flagLeaderReview))) {
      return req.error(409, 'This Bid has not been shared for Hiring Leader review.');
    }

    const [actionRows, reasonRows] = await Promise.all([
      db.read(ApplicantActions).columns('ID', 'ActionType').where({ ActionType: 920 }).limit(1),
      db.read(ApplicantActionReasons).columns('ID', 'ActionType', 'ActionRsn').where({ ActionType: 920, ActionRsn: reasonCode }).limit(1)
    ]);
    const action = actionRows && actionRows[0];
    const reason = reasonRows && reasonRows[0];
    if (!action || !reason) {
      return req.error(409, `Hiring Leader feedback configuration 920/${reasonCode} is missing. Apply DB-043.`);
    }

    const now = new Date().toISOString();
    const actor = trimText(req.user && req.user.id) || 'anonymous';
    await db.create(BidActions).entries({
      ID: cds.utils.uuid(),
      bid_ID: bidId,
      effectiveDate: now.substring(0, 10),
      action_ID: Number(action.ID),
      reason_ID: Number(reason.ID),
      disposition: bid.disposition || 'Submitted',
      notes: `Hiring Leader feedback: ${feedback}.`,
      actedBy: actor,
      changeDateTime: now
    });

    return {
      success: true,
      message: `Hiring Leader feedback recorded as ${feedback}.`,
      feedback
    };
  };
}

/**
 * Extracts a filter value from a CDS WHERE clause for a given field name.
 */
function _extractFilterValue(where, fieldName) {
  if (!where || !Array.isArray(where)) return null;
  for (let i = 0; i < where.length - 2; i++) {
    const left = where[i];
    const op = where[i + 1];
    const right = where[i + 2];
    if (left && Array.isArray(left.ref) && left.ref.includes(fieldName) && op === '=' && right && right.val !== undefined) {
      return String(right.val);
    }
  }
  return null;
}

module.exports = {
  generateRequisitionIds,
  enrichEligiblePositions,
  enrichRequisitions,
  onReadEligiblePositions,
  onReadRequisitions,
  onReadDraftInitWorkspace,
  onCreateDraftInitWorkspace,
  onCreateDraftRequisitions,
  onLeaderSave,
  onLeaderSendToApproval,
  onLeaderDiscard,
  onGetEligibleBidCodes,
  onReadLeaderReviewBids,
  onSubmitBidFeedback,
  onGetLeaderReviewResume
};
