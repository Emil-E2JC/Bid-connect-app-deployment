'use strict';

const { uniqueValues, formatEmployeeName, ACTIVE_BID_DISPOSITIONS } = require('../shared/utils');
const { buildRequisitionFinalityMap } = require('../shared/final-status');

// ─── CQN Helpers ─────────────────────────────────────────────────────────────

const EMPTY_UUID = '00000000-0000-0000-0000-000000000000';
const VIRTUAL_COUNT_FIELDS = ['bidsReceivedCount', 'activePostingsCount'];
const VIRTUAL_ORDER_FIELDS = [...VIRTUAL_COUNT_FIELDS, 'activePosting', 'postingId'];

function cloneQuery(query) {
  return JSON.parse(JSON.stringify(query));
}

function getReferenceName(token) {
  if (!token || !Array.isArray(token.ref) || token.ref.length === 0) return null;
  const last = token.ref[token.ref.length - 1];
  return typeof last === 'string' ? last : last.id;
}

function expressionReferencesField(expression, fieldName) {
  if (!expression) return false;
  if (Array.isArray(expression)) return expression.some(t => expressionReferencesField(t, fieldName));
  if (typeof expression !== 'object') return false;
  if (getReferenceName(expression) === fieldName) return true;
  return Object.values(expression).some(v => expressionReferencesField(v, fieldName));
}

function compareNumber(actual, operator, expected, upper) {
  const a = Number(actual || 0), e = Number(expected);
  switch (String(operator || '').toLowerCase()) {
    case '>': case 'gt': return a > e;
    case '>=': case 'ge': return a >= e;
    case '<': case 'lt': return a < e;
    case '<=': case 'le': return a <= e;
    case '=': case '==': case 'eq': return a === e;
    case '!=': case '<>': case 'ne': return a !== e;
    case 'between': return a >= e && a <= Number(upper);
    default: return false;
  }
}

function createIdPredicate(ids) {
  const clean = uniqueValues(ids);
  if (clean.length === 0) return [{ ref: ['ID'] }, '=', { val: EMPTY_UUID }];
  if (clean.length === 1) return [{ ref: ['ID'] }, '=', { val: clean[0] }];
  return [{ ref: ['ID'] }, 'in', { list: clean.map(id => ({ val: id })) }];
}

function rewriteCountExpression(expression, countRows, fieldName) {
  if (!Array.isArray(expression)) return expression;
  const rewritten = [];
  for (let i = 0; i < expression.length; i++) {
    const token = expression[i];
    if (token && Array.isArray(token.xpr)) {
      rewritten.push({ ...token, xpr: rewriteCountExpression(token.xpr, countRows, fieldName) });
      continue;
    }
    if (getReferenceName(token) !== fieldName) { rewritten.push(token); continue; }
    const op = expression[i + 1];
    const valToken = expression[i + 2];
    if (typeof op !== 'string' || !valToken) { rewritten.push(token); continue; }
    const normalizedOp = op.toLowerCase();
    let matchingIds;
    if (normalizedOp === 'in' && Array.isArray(valToken.list)) {
      const expected = valToken.list.map(e => Number(e.val));
      matchingIds = countRows.filter(r => expected.includes(Number(r[fieldName] || 0))).map(r => r.ID);
      rewritten.push(...createIdPredicate(matchingIds)); i += 2; continue;
    }
    if (normalizedOp === 'between' && expression[i + 3] === 'and') {
      matchingIds = countRows.filter(r => compareNumber(r[fieldName], normalizedOp, valToken.val, expression[i + 4]?.val)).map(r => r.ID);
      rewritten.push(...createIdPredicate(matchingIds)); i += 4; continue;
    }
    matchingIds = countRows.filter(r => compareNumber(r[fieldName], op, valToken.val)).map(r => r.ID);
    rewritten.push(...createIdPredicate(matchingIds)); i += 2;
  }
  return rewritten;
}

// ─── Count Index Builders ────────────────────────────────────────────────────

async function buildBidCountIndex(db) {
  const { Requisitions, Postings, PostingRequisitions, BidSubmissions } = db.entities;
  const [requisitions, postings, links, bids] = await Promise.all([
    db.read(Requisitions).columns('ID'),
    db.read(Postings).columns('ID', 'requisition_ID', 'status', 'isDeleted').where({ isDeleted: false }),
    db.read(PostingRequisitions).columns('posting_ID', 'requisition_ID').where({ isDeleted: false }),
    db.read(BidSubmissions).columns('posting_ID').where({ disposition: { in: ACTIVE_BID_DISPOSITIONS }, isDeleted: false })
  ]);

  const activePostingIds = new Set(postings.filter(p => p.status === 'Active').map(p => p.ID));
  const reqsByPosting = new Map();
  links.forEach(l => { if (activePostingIds.has(l.posting_ID) && l.requisition_ID) { if (!reqsByPosting.has(l.posting_ID)) reqsByPosting.set(l.posting_ID, new Set()); reqsByPosting.get(l.posting_ID).add(l.requisition_ID); } });
  postings.forEach(p => { if (activePostingIds.has(p.ID) && p.requisition_ID) { if (!reqsByPosting.has(p.ID)) reqsByPosting.set(p.ID, new Set()); reqsByPosting.get(p.ID).add(p.requisition_ID); } });

  const countByReq = new Map();
  for (const bid of bids) {
    const linked = reqsByPosting.get(bid.posting_ID) || new Set();
    linked.forEach(rId => countByReq.set(rId, (countByReq.get(rId) || 0) + 1));
  }
  return requisitions.map(r => ({ ID: r.ID, bidsReceivedCount: countByReq.get(r.ID) || 0 }));
}

async function buildActivePostingCountIndex(db) {
  const { Requisitions, Postings, PostingRequisitions } = db.entities;
  const [requisitions, postings, links] = await Promise.all([
    db.read(Requisitions).columns('ID'),
    db.read(Postings).columns('ID', 'requisition_ID', 'status', 'isDeleted').where({ status: 'Active', isDeleted: false }),
    db.read(PostingRequisitions).columns('posting_ID', 'requisition_ID').where({ isDeleted: false })
  ]);

  const activeIds = new Set(postings.map(p => p.ID).filter(Boolean));
  const postingsByReq = new Map();
  const add = (rId, pId) => { if (rId && pId && activeIds.has(pId)) { if (!postingsByReq.has(rId)) postingsByReq.set(rId, new Set()); postingsByReq.get(rId).add(pId); } };
  links.forEach(l => add(l.requisition_ID, l.posting_ID));
  postings.forEach(p => add(p.requisition_ID, p.ID));

  return requisitions.map(r => ({ ID: r.ID, activePostingsCount: postingsByReq.get(r.ID)?.size || 0 }));
}

// ─── Navigation CQN Rewriting ────────────────────────────────────────────────

function normalizeRefSegmentName(segment) {
  if (typeof segment === 'string') return segment.split('.').pop();
  if (segment && typeof segment.id === 'string') return segment.id.split('.').pop();
  return '';
}

function findEqualityValue(expression, fieldName) {
  if (!Array.isArray(expression)) return undefined;
  for (let i = 0; i < expression.length - 2; i++) {
    const left = expression[i], op = expression[i + 1], right = expression[i + 2];
    if (getReferenceName(left) === fieldName && op === '=' && right && Object.prototype.hasOwnProperty.call(right, 'val')) return right.val;
    if (left && Array.isArray(left.xpr)) { const v = findEqualityValue(left.xpr, fieldName); if (v !== undefined) return v; }
  }
  return undefined;
}

function addWherePredicate(existingWhere, predicate) {
  if (!Array.isArray(existingWhere) || existingWhere.length === 0) return predicate;
  return [{ xpr: existingWhere }, 'and', ...predicate];
}

function navigationParentId(req, firstSegment) {
  return req.params?.find(p => p && p.ID)?.ID ?? findEqualityValue(firstSegment && firstSegment.where, 'ID');
}

async function executeRemoteNavigationRead(db, req) {
  const sourceRef = req.query?.SELECT?.from?.ref;
  if (!Array.isArray(sourceRef) || sourceRef.length < 2) return { handled: false };

  const navName = normalizeRefSegmentName(sourceRef[sourceRef.length - 1]);
  const parentId = navigationParentId(req, sourceRef[0]);
  if (!parentId) return { handled: false };

  const directConfig = {
    postingLinks: { entity: db.entities.PostingRequisitions, fk: 'requisition_ID' },
    requisitionLinks: { entity: db.entities.PostingRequisitions, fk: 'posting_ID' },
    flexibleLocations: { entity: db.entities.RequisitionFlexibleLocations, fk: 'requisition_ID' },
    positions: { entity: db.entities.RequisitionPositions, fk: 'requisition_ID' },
    bids: { entity: db.entities.BidSubmissions, fk: 'posting_ID' }
  }[navName];

  if (directConfig && directConfig.entity) {
    const q = cloneQuery(req.query);
    q.SELECT.from = { ref: [directConfig.entity.name] };
    q.SELECT.where = addWherePredicate(q.SELECT.where, [{ ref: [directConfig.fk] }, '=', { val: parentId }]);
    return { handled: true, result: await db.run(q) };
  }

  // Legacy: Requisitions/postings composition
  if (navName === 'postings' && db.entities.PostingRequisitions && db.entities.Postings) {
    const [linkRows, legacyRows] = await Promise.all([
      db.read(db.entities.PostingRequisitions).columns('posting_ID').where({ requisition_ID: parentId, isDeleted: false }),
      db.read(db.entities.Postings).columns('ID').where({ requisition_ID: parentId, isDeleted: false })
    ]);
    const postingIds = uniqueValues([...linkRows.map(r => r.posting_ID), ...legacyRows.map(r => r.ID)]);
    const q = cloneQuery(req.query);
    q.SELECT.from = { ref: [db.entities.Postings.name] };
    q.SELECT.where = addWherePredicate(q.SELECT.where,
      postingIds.length > 0
        ? [{ ref: ['ID'] }, 'in', { list: postingIds.map(id => ({ val: id })) }]
        : [{ ref: ['ID'] }, '=', { val: EMPTY_UUID }]
    );
    return { handled: true, result: await db.run(q) };
  }

  return { handled: false };
}

// ─── Query Preparation (virtual count filter/sort rewriting) ─────────────────

/**
 * Resolves a postingId filter value to requisition IDs via PostingRequisitions
 * and the legacy Postings.requisition_ID FK.
 */
async function resolvePostingIdFilter(db, postingIdValue) {
  const { Postings, PostingRequisitions } = db.entities;
  const trimmedValue = String(postingIdValue || '').trim();
  if (!trimmedValue) return null;

  // Find the Posting by its postingId (human-readable, e.g. "POST-001")
  const postingRows = await db.read(Postings)
    .columns('ID', 'requisition_ID')
    .where({ postingId: trimmedValue, isDeleted: false });

  if (postingRows.length === 0) return [];

  const postingUuids = postingRows.map(p => p.ID).filter(Boolean);
  const legacyReqIds = postingRows.map(p => p.requisition_ID).filter(Boolean);

  // Resolve via join table
  const linkRows = postingUuids.length > 0
    ? await db.read(PostingRequisitions)
        .columns('requisition_ID')
        .where({ posting_ID: { in: postingUuids }, isDeleted: false })
    : [];

  const reqIds = uniqueValues([
    ...linkRows.map(l => l.requisition_ID),
    ...legacyReqIds
  ]);

  return reqIds;
}

/**
 * Extracts and removes a virtual field filter from the CQN WHERE expression.
 * Returns { value, remainingWhere } where value is the filter value (or null).
 */
function extractVirtualFieldFilter(expression, fieldName) {
  if (!Array.isArray(expression) || expression.length === 0) {
    return { value: null, remaining: expression };
  }

  // Simple case: [ref, '=', val]
  if (expression.length === 3 &&
      getReferenceName(expression[0]) === fieldName &&
      expression[1] === '=' &&
      expression[2] && Object.prototype.hasOwnProperty.call(expression[2], 'val')) {
    return { value: expression[2].val, remaining: [] };
  }

  // Compound case: look for the field in AND chains
  const remaining = [];
  let value = null;
  let i = 0;
  while (i < expression.length) {
    const token = expression[i];

    // Check if this is a fieldName = val triple
    if (i + 2 < expression.length &&
        getReferenceName(token) === fieldName &&
        expression[i + 1] === '=' &&
        expression[i + 2] && Object.prototype.hasOwnProperty.call(expression[i + 2], 'val')) {
      value = expression[i + 2].val;
      // Skip the triple and any trailing 'and'
      i += 3;
      if (expression[i] === 'and') i++;
      continue;
    }

    // Check nested xpr
    if (token && Array.isArray(token.xpr)) {
      const nested = extractVirtualFieldFilter(token.xpr, fieldName);
      if (nested.value !== null) {
        value = nested.value;
        if (nested.remaining && nested.remaining.length > 0) {
          remaining.push({ ...token, xpr: nested.remaining });
        }
        i++;
        if (expression[i] === 'and') i++;
        continue;
      }
    }

    remaining.push(token);
    i++;
  }

  // Clean up leading/trailing 'and'
  while (remaining.length > 0 && remaining[0] === 'and') remaining.shift();
  while (remaining.length > 0 && remaining[remaining.length - 1] === 'and') remaining.pop();

  return { value, remaining };
}

async function prepareRequisitionRead(db, query) {
  const remoteQuery = cloneQuery(query);
  const select = remoteQuery.SELECT || {};
  const originalSelect = query.SELECT || {};

  // Handle the Active Posting virtual field and its legacy postingId alias.
  for (const fieldName of ['activePosting', 'postingId']) {
    if (!expressionReferencesField(select.where, fieldName)) continue;
    const extracted = extractVirtualFieldFilter(select.where, fieldName);
    select.where = extracted.remaining;

    if (extracted.value) {
      const reqIds = await resolvePostingIdFilter(db, extracted.value);
      if (reqIds !== null) {
        const idPredicate = reqIds.length > 0
          ? createIdPredicate(reqIds)
          : [{ ref: ['ID'] }, '=', { val: EMPTY_UUID }];
        select.where = select.where && select.where.length > 0
          ? [{ xpr: select.where }, 'and', ...idPredicate]
          : idPredicate;
      }
    }
  }

  // Handle virtual count field filters
  for (const fieldName of VIRTUAL_COUNT_FIELDS) {
    if (!expressionReferencesField(select.where, fieldName)) continue;
    const countRows = fieldName === 'bidsReceivedCount'
      ? await buildBidCountIndex(db)
      : await buildActivePostingCountIndex(db);
    select.where = rewriteCountExpression(select.where, countRows, fieldName);
  }

  const hasVirtualOrder = VIRTUAL_ORDER_FIELDS.some(f => expressionReferencesField(select.orderBy, f));
  const localOrderBy = hasVirtualOrder ? cloneQuery(select.orderBy) : null;
  const localLimit = hasVirtualOrder ? cloneQuery(select.limit || null) : null;
  if (hasVirtualOrder) { delete select.orderBy; delete select.limit; }

  return { remoteQuery, localOrderBy, localLimit, includeCount: Boolean(originalSelect.count) };
}

// ─── Result Enrichment ───────────────────────────────────────────────────────

async function enrichRequisitionSearchRows(db, result) {
  if (!result) return result;
  const rows = Array.isArray(result) ? result : [result];
  const requisitionIds = [...new Set(rows.map(r => r.ID).filter(Boolean))];

  rows.forEach(r => {
    r.activePostingsCount = 0;
    r.activePosting = '';
    r.postingId = '';
    r.bidsReceivedCount = 0;
    r.hiringLeaderName = formatEmployeeName(r.hiringLeader, r.hiringLeader_employeeId);
    r.requisitionPageTitle = r.requisitionId ? `Requisition Details - ${r.requisitionId}` : 'Requisition Details';
    if (r.status === 'Cancelled') r.approvalStatus = 'Cancelled';
    const initialReason = r.requisitionStatusReasonDescription || '';
    r.requisitionHeaderStatus = `Status: ${r.status || '-'} | Approval Status: ${r.approvalStatus || '-'} | Status Reason: ${initialReason || '-'}`;
  });

  if (requisitionIds.length === 0) return result;

  const {
    BidSubmissions, Postings, PostingRequisitions, Requisitions, Positions, Employees,
    RequisitionStatuses, RequisitionStatusReasons, AwardDispositions, HowFilledOptions
  } = db.entities;

  const [reqMasterRows, postingLinks, legacyPostingRows, statusRows, statusReasonRows, awardDispositionRows, howFilledRows, finalityMap] = await Promise.all([
    db.read(Requisitions).columns(
      'ID', 'requisitionId', 'status', 'approvalStatus', 'hiringLeader_employeeId', 'primaryPosition_positionId',
      'requisitionStatusCode', 'requisitionStatusReasonCode', 'awardDispositionStatus', 'howFilled'
    ).where({ ID: { in: requisitionIds } }),
    db.read(PostingRequisitions).columns('posting_ID', 'requisition_ID').where({ requisition_ID: { in: requisitionIds }, isDeleted: false }),
    db.read(Postings).columns('ID', 'postingId', 'requisition_ID', 'status', 'isDeleted').where({ requisition_ID: { in: requisitionIds }, isDeleted: false }),
    db.read(RequisitionStatuses).columns('ReqStat', 'ReqStatDesc'),
    db.read(RequisitionStatusReasons).columns('ReqStat', 'ReqStatReas', 'ReqStatReasDesc'),
    db.read(AwardDispositions).columns('AwardDispStat', 'AwardDispStatDesc', 'Selectable'),
    db.read(HowFilledOptions).columns('HowFilledCd', 'HowFilledDesc'),
    buildRequisitionFinalityMap(db, requisitionIds)
  ]);
  const statusByCode = new Map((statusRows || []).map((status) => [Number(status.ReqStat), status.ReqStatDesc || '']));
  const statusReasonByKey = new Map((statusReasonRows || []).map((reason) => [
    `${Number(reason.ReqStat)}|${String(reason.ReqStatReas || '')}`,
    reason.ReqStatReasDesc || ''
  ]));
  const awardDispositionByCode = new Map((awardDispositionRows || []).map((disposition) => [
    Number(disposition.AwardDispStat),
    { description: disposition.AwardDispStatDesc || '', selectable: disposition.Selectable || '' }
  ]));
  const howFilledByCode = new Map((howFilledRows || []).map((option) => [Number(option.HowFilledCd), option.HowFilledDesc || '']));

  const postingIds = uniqueValues([...postingLinks.map(l => l.posting_ID), ...legacyPostingRows.map(p => p.ID)]);
  const linkedPostingRows = postingIds.length > 0
    ? await db.read(Postings).columns('ID', 'postingId', 'requisition_ID', 'status', 'isDeleted').where({ ID: { in: postingIds }, isDeleted: false })
    : [];

  const postingById = new Map();
  [...linkedPostingRows, ...legacyPostingRows].forEach(p => { if (p?.ID && !postingById.has(p.ID)) postingById.set(p.ID, p); });
  const activePostingIds = new Set([...postingById.values()].filter(p => p.status === 'Active').map(p => p.ID));
  const allPostingIds = new Set([...postingById.keys()]);

  const activeBids = activePostingIds.size > 0
    ? await db.read(BidSubmissions).columns('posting_ID').where({ posting_ID: { in: [...activePostingIds] }, disposition: { in: ACTIVE_BID_DISPOSITIONS }, isDeleted: false })
    : [];

  // Build count maps
  const reqsByPosting = new Map();
  const activePostingsByReq = new Map();
  const allPostingsByReq = new Map();
  const addLink = (pId, rId) => {
    if (!allPostingIds.has(pId) || !rId) return;
    // Track all postings for display (regardless of status)
    if (!allPostingsByReq.has(rId)) allPostingsByReq.set(rId, new Set());
    allPostingsByReq.get(rId).add(pId);
    // Track only active postings for bid counts
    if (!activePostingIds.has(pId)) return;
    if (!reqsByPosting.has(pId)) reqsByPosting.set(pId, new Set());
    reqsByPosting.get(pId).add(rId);
    if (!activePostingsByReq.has(rId)) activePostingsByReq.set(rId, new Set());
    activePostingsByReq.get(rId).add(pId);
  };
  postingLinks.forEach(l => addLink(l.posting_ID, l.requisition_ID));
  legacyPostingRows.forEach(p => addLink(p.ID, p.requisition_ID));

  const bidCountByReq = new Map();
  for (const bid of activeBids) {
    const linked = reqsByPosting.get(bid.posting_ID) || new Set();
    linked.forEach(rId => bidCountByReq.set(rId, (bidCountByReq.get(rId) || 0) + 1));
  }

  // Resolve hiring leader — always load position managers for read-time resolution
  const reqMasterById = new Map(reqMasterRows.map(r => [r.ID, r]));
  const positionIds = [...new Set(reqMasterRows.map(r => r.primaryPosition_positionId).filter(Boolean))];
  const positionRows = positionIds.length > 0 ? await db.read(Positions).columns('positionId', 'manager_employeeId').where({ positionId: { in: positionIds } }) : [];
  const posById = new Map(positionRows.map(p => [p.positionId, p]));

  const employeeIds = new Set();
  for (const req of reqMasterRows) {
    // Collect both: stored hiringLeader (for closed) and position manager (for active)
    if (req.hiringLeader_employeeId) employeeIds.add(req.hiringLeader_employeeId);
    const pos = posById.get(req.primaryPosition_positionId);
    if (pos?.manager_employeeId) employeeIds.add(pos.manager_employeeId);
  }
  const employeeRows = employeeIds.size > 0 ? await db.read(Employees).columns('employeeId', 'legalFirstName', 'legalLastName', 'workEmail').where({ employeeId: { in: [...employeeIds] } }) : [];
  const empById = new Map(employeeRows.map(e => [e.employeeId, e]));

  rows.forEach(row => {
    const allIds = [...(allPostingsByReq.get(row.ID) || new Set())];
    const postingNames = allIds
      .map(id => postingById.get(id)?.postingId)
      .filter(Boolean)
      .sort((left, right) => String(left).localeCompare(String(right), undefined, { numeric: true }));
    const activeIds = [...(activePostingsByReq.get(row.ID) || new Set())];
    row.activePostingsCount = activeIds.length;
    row.activePosting = postingNames.join(', ');
    // Legacy alias retained for service compatibility but hidden from Fiori UIs.
    row.postingId = row.activePosting;
    row.bidsReceivedCount = bidCountByReq.get(row.ID) || 0;

    const req = reqMasterById.get(row.ID);
    const pos = posById.get(req?.primaryPosition_positionId);
    // Hiring Leader Resolution: for active requisitions, always use position.manager (current).
    // For closed requisitions, use the stored hiringLeader (snapshotted at close time).
    const CLOSED_STATUSES = ['Closed', 'Cancelled', 'ReleasedURA'];
    const isClosed = CLOSED_STATUSES.includes(req?.status || row.status);
    const leaderId = isClosed
      ? (req?.hiringLeader_employeeId || pos?.manager_employeeId)
      : (pos?.manager_employeeId || req?.hiringLeader_employeeId);
    row.hiringLeaderName = formatEmployeeName(empById.get(leaderId), leaderId);
    row.status = row.status || req?.status || null;
    row.approvalStatus = row.approvalStatus || req?.approvalStatus || null;
    if (row.status === 'Cancelled') row.approvalStatus = 'Cancelled';
    const reqNumber = row.requisitionId || req?.requisitionId;
    row.requisitionPageTitle = reqNumber ? `Requisition Details - ${reqNumber}` : 'Requisition Details';
    const requisitionStatusCode = Number(req?.requisitionStatusCode ?? row.requisitionStatusCode ?? 0);
    const requisitionStatusReasonCode = String(req?.requisitionStatusReasonCode ?? row.requisitionStatusReasonCode ?? '');
    const reasonKey = `${requisitionStatusCode}|${requisitionStatusReasonCode}`;
    const statusReasonDescription = statusReasonByKey.get(reasonKey) || '';
    const awardDispositionCode = Number(req?.awardDispositionStatus ?? row.awardDispositionStatus ?? 0);
    const awardDisposition = awardDispositionByCode.get(awardDispositionCode) || {};
    const howFilledCode = Number(req?.howFilled ?? row.howFilled ?? 0);

    row.requisitionStatusDescription = statusByCode.get(requisitionStatusCode) || row.status || '';
    row.requisitionStatusReasonDescription = statusReasonDescription;
    row.awardDispositionDescription = awardDisposition.description || '';
    row.awardDispositionSelectable = awardDisposition.selectable || '';
    row.allBiddersFinal = finalityMap.get(row.ID) === true;
    row.howFilledDescription = howFilledByCode.get(howFilledCode) || '';
    row.requisitionHeaderStatus = `Status: ${row.status || '-'} | Approval Status: ${row.approvalStatus || '-'} | Status Reason: ${statusReasonDescription || '-'}`;
  });

  return result;
}

// ─── Local Sort/Page (for virtual field ordering) ────────────────────────────

function getPathValue(row, reference) {
  if (!row || !Array.isArray(reference)) return undefined;
  return reference.reduce((v, seg) => {
    if (v == null) return undefined;
    const key = typeof seg === 'string' ? seg : seg.id;
    return v[key];
  }, row);
}

function applyLocalOrderAndLimit(result, orderBy, limit, includeCount) {
  if (!Array.isArray(result)) return result;
  const rows = [...result];
  if (Array.isArray(orderBy) && orderBy.length > 0) {
    rows.sort((a, b) => {
      for (const item of orderBy) {
        const av = getPathValue(a, item.ref), bv = getPathValue(b, item.ref);
        let cmp = typeof av === 'number' || typeof bv === 'number'
          ? Number(av || 0) - Number(bv || 0)
          : String(av || '').localeCompare(String(bv || ''));
        if (cmp !== 0) return item.sort === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  }
  const total = rows.length;
  const offset = limit?.offset ? Number(limit.offset.val || 0) : 0;
  const rowCount = limit?.rows ? Number(limit.rows.val) : undefined;
  const paged = Number.isFinite(rowCount) ? rows.slice(offset, offset + rowCount) : rows.slice(offset);
  if (includeCount) paged.$count = total;
  return paged;
}

// ─── Main READ Handler Factory ───────────────────────────────────────────────

function onReadRequisitions(db) {
  return async (req) => {
    // Handle navigation reads (postingLinks, bids, flexibleLocations, etc.)
    const navResult = await executeRemoteNavigationRead(db, req);
    if (navResult.handled) return navResult.result;

    // Prepare query (rewrite virtual count filters/sorts)
    const plan = await prepareRequisitionRead(db, req.query);
    const remoteResult = await db.run(plan.remoteQuery);
    const enriched = await enrichRequisitionSearchRows(db, remoteResult);

    if (plan.localOrderBy) {
      return applyLocalOrderAndLimit(enriched, plan.localOrderBy, plan.localLimit, plan.includeCount);
    }
    return enriched;
  };
}

module.exports = {
  enrichRequisitionSearchRows,
  executeRemoteNavigationRead,
  prepareRequisitionRead,
  applyLocalOrderAndLimit,
  onReadRequisitions
};
