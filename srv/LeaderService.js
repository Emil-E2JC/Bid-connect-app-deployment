'use strict';

const cds = require('@sap/cds');
const { getDb } = require('./lib/shared/db');
const leaderHandlers = require('./lib/handlers/leader-position');

module.exports = cds.service.impl(async function () {
  const db = await getDb();
  const { EligiblePositions, Requisitions, DraftInitWorkspace, LeaderReviewBids } = this.entities;

  // ─── READ: Generic delegation for @cds.persistence.skip entities ───────────
  this.on('READ', '*', async (req, next) => {
    if (req.target === EligiblePositions || req.target === Requisitions || req.target === DraftInitWorkspace || req.target === LeaderReviewBids) return next();
    return db.run(req.query);
  });

  // ─── EligiblePositions: only show Active positions ─────────────────────────
  this.before('READ', EligiblePositions, (req) => {
    req.query.where({ status: 'Active', isDeleted: false });
  });

  // ─── READ: entities requiring enrichment ───────────────────────────────────
  // All lookup entities (Locations, Unions, VacancyReasons, JobCodes, etc.)
  // delegate automatically via CDS projection — no handler needed.
  this.on('READ', EligiblePositions, leaderHandlers.onReadEligiblePositions(db));
  this.on('READ', Requisitions, leaderHandlers.onReadRequisitions(db));
  this.on('READ', DraftInitWorkspace, leaderHandlers.onReadDraftInitWorkspace());

  // ─── Draft Creation ────────────────────────────────────────────────────────
  this.on('CREATE', DraftInitWorkspace, leaderHandlers.onCreateDraftInitWorkspace(db));
  this.on('createDraftRequisitions', leaderHandlers.onCreateDraftRequisitions(db));

  // ─── Leader Review Bids ────────────────────────────────────────────────────
  this.on('READ', LeaderReviewBids, leaderHandlers.onReadLeaderReviewBids(db));
  this.on('submitBidFeedback', leaderHandlers.onSubmitBidFeedback(db));
  this.on('getLeaderReviewResume', leaderHandlers.onGetLeaderReviewResume(db));

  // ─── Requisition Actions ───────────────────────────────────────────────────
  this.on('saveRequisition', Requisitions, leaderHandlers.onLeaderSave(db));
  this.on('sendToApproval', Requisitions, leaderHandlers.onLeaderSendToApproval(db));
  this.on('discardRequisition', Requisitions, leaderHandlers.onLeaderDiscard(db));
  this.on('getEligibleBidCodes', Requisitions, leaderHandlers.onGetEligibleBidCodes(db));
});
