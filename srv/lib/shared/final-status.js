'use strict';

const { uniqueValues } = require('./utils');

const TERMINAL_BID_DISPOSITIONS = new Set(['Withdrawn', 'Awarded', 'Bypassed', 'Declined', 'NotSelected']);

function isTrue(value) {
  return value === true || value === 1 || String(value == null ? '' : value).trim().toLowerCase() === 'true' || String(value).trim() === '1';
}

async function buildRequisitionFinalityMap(db, requisitionIds = []) {
  const ids = uniqueValues(requisitionIds);
  const result = new Map(ids.map((id) => [id, false]));
  if (!ids.length) return result;

  const {
    PostingRequisitions, Postings, BidSubmissions, ApplicantActionReasons,
    AwardRequisitionAllocations
  } = db.entities;
  if (!Postings || !BidSubmissions || !ApplicantActionReasons) return result;

  const [links, legacy] = await Promise.all([
    PostingRequisitions
      ? db.read(PostingRequisitions).columns('posting_ID', 'requisition_ID').where({ requisition_ID: { in: ids }, isDeleted: false })
      : Promise.resolve([]),
    db.read(Postings).columns('ID', 'requisition_ID', 'status', 'isDeleted').where({ requisition_ID: { in: ids }, isDeleted: false })
  ]);

  const linkedPostingIds = uniqueValues([...(links || []).map((r) => r.posting_ID), ...(legacy || []).map((r) => r.ID)]);
  if (!linkedPostingIds.length) return result;

  const postingRows = await db.read(Postings).columns('ID', 'requisition_ID', 'status', 'isDeleted')
    .where({ ID: { in: linkedPostingIds }, isDeleted: false });
  const usablePostingIds = new Set((postingRows || []).filter((p) => p.status !== 'Cancelled').map((p) => p.ID));
  if (!usablePostingIds.size) return result;

  const reqsByPosting = new Map();
  const add = (postingId, reqId) => {
    if (!postingId || !reqId || !usablePostingIds.has(postingId) || !result.has(reqId)) return;
    if (!reqsByPosting.has(postingId)) reqsByPosting.set(postingId, new Set());
    reqsByPosting.get(postingId).add(reqId);
  };
  (links || []).forEach((r) => add(r.posting_ID, r.requisition_ID));
  (postingRows || []).forEach((r) => add(r.ID, r.requisition_ID));

  const [bids, allocations] = await Promise.all([
    db.read(BidSubmissions)
      .columns('ID', 'posting_ID', 'disposition', 'lastActionReason_ID', 'isDeleted')
      .where({ posting_ID: { in: [...usablePostingIds] }, isDeleted: false }),
    AwardRequisitionAllocations
      ? db.read(AwardRequisitionAllocations)
          .columns('bid_ID', 'posting_ID', 'requisition_ID', 'status', 'isDeleted')
          .where({ posting_ID: { in: [...usablePostingIds] }, status: 'Active', isDeleted: false })
      : Promise.resolve([])
  ]);

  const reasonIds = uniqueValues((bids || []).map((b) => b.lastActionReason_ID));
  const reasonRows = reasonIds.length
    ? await db.read(ApplicantActionReasons).columns('ID', 'IsFinal').where({ ID: { in: reasonIds } })
    : [];
  const finalByReason = new Map((reasonRows || []).map((r) => [r.ID, isTrue(r.IsFinal)]));

  // Requisition finality follows the same allocation-aware ownership model as
  // Bid action driven Requisition updates. Once a Bid has an active allocation,
  // that Bid affects only its allocated Requisition. Unallocated Bids affect only
  // Requisitions on the Posting that are still unallocated. This prevents one
  // filled vacancy from being blocked by bidders who can now affect only another
  // vacancy on the same multi-Requisition Posting.
  const allocatedReqsByPosting = new Map();
  const allocatedReqsByBid = new Map();
  (allocations || []).forEach((allocation) => {
    if (!allocation.posting_ID || !allocation.requisition_ID) return;
    if (!allocatedReqsByPosting.has(allocation.posting_ID)) allocatedReqsByPosting.set(allocation.posting_ID, new Set());
    allocatedReqsByPosting.get(allocation.posting_ID).add(allocation.requisition_ID);
    if (allocation.bid_ID) {
      if (!allocatedReqsByBid.has(allocation.bid_ID)) allocatedReqsByBid.set(allocation.bid_ID, new Set());
      allocatedReqsByBid.get(allocation.bid_ID).add(allocation.requisition_ID);
    }
  });

  const bidsByReq = new Map(ids.map((id) => [id, []]));
  (bids || []).forEach((bid) => {
    const linkedReqs = reqsByPosting.get(bid.posting_ID) || new Set();
    const ownAllocatedReqs = allocatedReqsByBid.get(bid.ID);
    if (ownAllocatedReqs && ownAllocatedReqs.size) {
      ownAllocatedReqs.forEach((reqId) => {
        if (linkedReqs.has(reqId) && bidsByReq.has(reqId)) bidsByReq.get(reqId).push(bid);
      });
      return;
    }

    const allocatedReqs = allocatedReqsByPosting.get(bid.posting_ID) || new Set();
    linkedReqs.forEach((reqId) => {
      if (!allocatedReqs.has(reqId) && bidsByReq.has(reqId)) bidsByReq.get(reqId).push(bid);
    });
  });

  ids.forEach((reqId) => {
    const reqBids = bidsByReq.get(reqId) || [];
    const allFinal = reqBids.length > 0 && reqBids.every((bid) =>
      TERMINAL_BID_DISPOSITIONS.has(String(bid.disposition || '')) || finalByReason.get(bid.lastActionReason_ID) === true
    );
    result.set(reqId, allFinal);
  });
  return result;
}

async function allBiddersFinalForRequisition(db, requisitionId) {
  const map = await buildRequisitionFinalityMap(db, [requisitionId]);
  return map.get(requisitionId) === true;
}

module.exports = { buildRequisitionFinalityMap, allBiddersFinalForRequisition };
