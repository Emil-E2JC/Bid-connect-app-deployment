namespace htr.e0006.bidconnect.report;

using { htr.e0006.bidconnect.service.BidConnectDataService as db } from './external/BidConnectExternalService';

service ReportService @(path: '/odata/v4/report')
  // @requires: ['Report', 'Admin', 'CJBT']
{

  // ─── Lookup Entities (for value-help dropdowns) ────────────────────────────

  @readonly entity Unions as projection on db.Unions;

  // Snapshot entities for snapshot-first report reads on closed postings.
  // Report handlers use the shared snapshot-resolver to prefer frozen data
  // (position + bidder) over live data once a posting is Closed.
  @readonly entity EmployeeSnapshots as projection on db.EmployeeSnapshots;
  @readonly entity PostingPositionSnapshots as projection on db.PostingPositionSnapshots;

  // ─── Awards Report ─────────────────────────────────────────────────────────
  // Filter: Union + Start/End Date on Award Disposition Status Date
  // Where: Award Disposition in (01, 02, 05)

  @readonly entity AwardsReport {
    key ID                    : UUID;
        union                 : String(40);
        unionDescription      : String(255);
        dateFrom              : Date;
        dateTo                : Date;
        awardDispositionDate  : Date;
        awardDispositionCode  : Integer;
        awardDispositionDesc  : String(80);
        employeeName          : String(160);
        employeeId            : String(20);
        positionTitle         : String(160);
        requisitionId         : String(30);
        headquarters          : String(255);
        bidCode               : String(40);
        contractSection       : String(80);
        howFilled             : String(80);
        reportDate            : Date;
  };

  // ─── Withdrawn Report ──────────────────────────────────────────────────────
  // Filter: Union + Start/End Date on Action Date
  // Where: Action = 45 (Withdrawn)

  @readonly entity WithdrawnReport {
    key ID                    : UUID;
        union                 : String(40);
        unionDescription      : String(255);
        dateFrom              : Date;
        dateTo                : Date;
        actionDate            : Date;
        employeeName          : String(160);
        employeeId            : String(20);
        positionTitle         : String(160);
        requisitionId         : String(30);
        headquarters          : String(255);
        bidCode               : String(40);
        disposition           : String(30);
  };

  // ─── No Qual Bidder Report ─────────────────────────────────────────────────
  // Filter: Union + Start/End Date on Award Disposition Status Date
  // Where: Award Disposition = 30
  //   AND (ESC: HowFilled in (93,94,95,96,97,98))
  //    OR (IBEW: HowFilled = 10 AND Contract Section in (205.13, 18.12, 305))

  @readonly entity NoQualBidderReport {
    key ID                    : UUID;
        union                 : String(40);
        unionDescription      : String(255);
        dateFrom              : Date;
        dateTo                : Date;
        awardDispositionDate  : Date;
        employeeName          : String(160);
        employeeId            : String(20);
        positionTitle         : String(160);
        requisitionId         : String(30);
        headquarters          : String(255);
        bidCode               : String(40);
        contractSection       : String(80);
        howFilled             : String(80);
        howFilledCode         : Integer;
        priorityScenario      : String(20);
  };

  // ─── Bypass Report ─────────────────────────────────────────────────────────
  // Filter: Union + Requisition Status Date = Run Date
  // Where: Requisition Status = 2
  // For each requisition: find all actions where Action = 10 (regardless of date)

  @readonly entity BypassReport {
    key ID                    : UUID;
        union                 : String(40);
        unionDescription      : String(255);
        runDate               : Date;
        requisitionId         : String(30);
        requisitionStatusDate : Date;
        positionTitle         : String(160);
        headquarters          : String(255);
        bidCode               : String(40);
        employeeName          : String(160);
        employeeId            : String(20);
        actionDate            : Date;
        actionReason          : String(100);
        bidPriority           : String(3);
  };
}

// ─── Type Annotations ────────────────────────────────────────────────────────

// Timestamp fields are NOT annotated with @odata.Type:'Edm.Date' to preserve
// timezone information. The UI formatDate formatter converts to local date display.
