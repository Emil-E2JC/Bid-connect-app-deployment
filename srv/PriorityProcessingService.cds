namespace htr.e0006.bidconnect.priority;

using { htr.e0006.bidconnect.service.BidConnectDataService as db } from './external/BidConnectExternalService';

type PriorityRunResult {
  success               : Boolean;
  runId                 : String(40);
  runKey                : UUID;
  postingId             : String(30);
  scenario              : String(20);
  status                : String(30);
  message               : String(1000);
  totalBids             : Integer;
  processedBids         : Integer;
  matchedBids           : Integer;
  unmatchedBids         : Integer;
  errorBids             : Integer;
  idempotentReplay      : Boolean;
  simulationMode        : Boolean;
  detailsJson           : LargeString;
}

type PriorityBatchResult {
  success               : Boolean;
  simulationMode        : Boolean;
  status                : String(30);
  message               : String(1000);
  postingsFound         : Integer;
  postingsProcessed     : Integer;
  postingsClosed        : Integer;
  errorPostings         : Integer;
  totalBids             : Integer;
  matchedBids           : Integer;
  unmatchedBids         : Integer;
  errorBids             : Integer;
  detailsJson           : LargeString;
}

// Invoked by CPI as a scheduled Job (technical caller), and by PriorityProcessor
// users for manual/simulation runs. Restrict to those scopes when auth is
// enabled. Kept commented during dev phase.
// @requires: ['PriorityProcessor', 'IntegrationUser']
service PriorityProcessingService @(path: '/api/bid-priority') {
  @readonly entity Runs        as projection on db.BidPriorityRuns;
  @readonly entity Evaluations as projection on db.BidPriorityEvaluations;
  @readonly entity Snapshots   as projection on db.EmployeeSnapshots;
  @readonly entity PositionSnapshots as projection on db.PostingPositionSnapshots;

  /**
   * Process one expired/Closed Posting. simulationMode evaluates the same
   * rules without closing the Posting or creating/updating any database rows.
   */
  action processPostingPriorities(
    postingKey    : UUID,
    postingId     : String(30),
    scenario      : String(20),
    correlationId : String(120),
    forceReprocess: Boolean,
    simulationMode: Boolean,
    ruleArchiveKey: UUID
  ) returns PriorityRunResult;

  /**
   * Productive scheduler entry point. It finds every Active Posting whose
   * close date/time has passed, closes all of them first, then snapshots the
   * bidding Employees and assigns Bid priorities. In simulation mode the same
   * population is evaluated without database updates.
   */
  action processExpiredPostingPriorities(
    asOf               : Timestamp,
    correlationIdPrefix: String(80),
    maxPostings        : Integer,
    simulationMode     : Boolean,
    ruleArchiveKey     : UUID
  ) returns PriorityBatchResult;

  function getPostingPriorityStatus(
    postingKey : UUID,
    postingId  : String(30)
  ) returns PriorityRunResult;
}
