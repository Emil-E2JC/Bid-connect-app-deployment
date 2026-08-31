namespace htr.e0006.bidconnect.awardprocessing;

using { htr.e0006.bidconnect.service.BidConnectDataService as db } from './external/BidConnectExternalService';

type AwardFillBatchResult {
  success          : Boolean;
  simulationMode   : Boolean;
  status           : String(30);
  message          : String(1000);
  awardsFound      : Integer;
  awardsProcessed  : Integer;
  awardErrors      : Integer;
  detailsJson      : LargeString;
}

/**
 * Separate technical endpoint for Report-Date Award processing. The existing
 * PriorityProcessingService scheduler remains focused only on Posting closure
 * and Bid priority assignment. External scheduling and the Admin console call
 * this service independently.
 *
 * Reuse the existing PriorityProcessor technical role so the currently
 * governed scheduler credential can invoke the new endpoint without granting
 * broader CJBT/Admin application access.
 */
@requires: 'PriorityProcessor'
service AwardProcessingService @(path: '/api/award-fill') {
  action processDueAwards(
    asOf               : Timestamp,
    correlationIdPrefix: String(80),
    maxAwards          : Integer,
    simulationMode     : Boolean
  ) returns AwardFillBatchResult;
}
