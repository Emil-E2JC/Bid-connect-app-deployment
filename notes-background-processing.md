# Background Processing Services

## Overview

BidConnect has three background services triggered by CPI or external schedulers:

1. **PriorityProcessingService** — Bid priority calculation + Posting close
2. **AwardProcessingService** — Award lifecycle (AwardFilled transition + EC Position Update)
3. **URA (ReleasedURA)** — Manual status transition via CJBT UI (no interface)

---

## 1. Priority Processing Service

**Service Path:** `/api/bid-priority`  
**File:** `srv/PriorityProcessingService.js` + `srv/PriorityProcessingService.cds`  
**Role:** `PriorityProcessor`

### Entry Points

| Action | Purpose | Trigger |
|--------|---------|---------|
| `processPostingPriorities` | Process a single posting | Manual / CJBT UI |
| `processExpiredPostingPriorities` | Batch — find and process all expired Active postings | External scheduler (SAP Job Scheduling Service) |
| `getPostingPriorityStatus` | Query status of a posting's priority run | Read-only |

### Batch Scheduler Flow (`processExpiredPostingPriorities`)

Called periodically by an external scheduler (e.g., nightly job):

```
1. Find all Active Postings where endDate/postingCloseDateTime has passed
2. For each eligible Posting:
   a. Close the Posting (status = 'Closed')
   b. Run priority processing (see below)
3. Return aggregate results
```

**Parameters:**
- `asOf` — Evaluation timestamp (defaults to now)
- `simulationMode` — If true, evaluates without DB writes
- `maxPostings` — Limit (default 500, max 1000)
- `ruleArchiveKey` — Use archived rules (simulation only)

### Single Posting Priority Processing Flow

```
1. VALIDATE
   - Posting must be Active/Closed + past its close date
   - Cannot be Cancelled or still open
   - Idempotent: returns existing result if correlationId matches prior run

2. CLOSE POSTING (if Active and expired)
   - Sets status = 'Closed', records statusDate

3. LOAD CONFIGURATION
   - Resolve primary requisition and position from posting
   - Derive priority scenario (IBEW / ESC / TRANSFER) from:
     * Position.careerStage
     * Position.union
     * BidCode.FullPartTimeCd
   - Load active BidPriorityRuleSet for the derived scenario
   - Filter rules by effective date
   - Load reference data: JobLOPs, HeadquarterBidRights, ServiceRepresentativeJobCodes

4. LOAD PROCESSABLE BIDS
   - All non-deleted bids with disposition in (Submitted, InProcess, Hold)
   - Submitted before posting close time

5. CREATE RUN RECORD
   - Generate run ID (BPR-YYYYMMDDHHMMSS-uuid8)
   - Persist BidPriorityRun header with configuration audit

6. FOR EACH BID (sequential):
   a. Load Employee record
   b. Resolve Position (from bid or primary requisition)
   c. Persist EmployeeSnapshot (immutable audit of all data at evaluation time)
   d. Evaluate against rules (BidPriorityEngine):
      - Iterate rules in sequence order
      - Check each rule's conditions against employee/position/LOP/HQ data
      - On first match: assign priority code from matched rule
   e. Update BidSubmissions: bidPriority, priorityStatus, priorityScenario, etc.
   f. Persist BidPriorityEvaluation with full trace JSON
   g. Write BidAction audit log entry (ActionType = 98)

7. RESEQUENCE BIDS
   - Assign bidSequence (1..N) ordered by:
     Priority Code -> Tie-Break Code -> Submission DateTime -> Bid Event ID

8. FINALIZE RUN
   - Update run status to Completed / CompletedWithErrors
   - Set posting.priorityProcessedAt and posting.priorityScenario
```

### Priority Scenario Derivation

The scenario (IBEW / ESC / TRANSFER) is determined per-posting from business data:

```
Position Career Stage + Position Union + BidCode FullPartTimeCd
  -> resolvePostingScenarioDetails() in BidPriorityEngine.js
  -> Returns one of: IBEW, ESC, TRANSFER
```

All bids on a posting use the SAME scenario (posting-governed, not employee-governed).

### Key Design Decisions

- **Idempotent** — correlationId-based replay detection
- **Simulation mode** — Full evaluation without DB writes
- **Rule archives** — Can evaluate using committed historical rule snapshots (simulation only)
- **Force reprocess** — Explicit opt-in to re-run an already-processed posting

---

## 2. Posting Close

**There is NO separate Posting Close service or scheduled job.**

Posting closure is embedded within the PriorityProcessingService:

| Scenario | How It Closes |
|----------|---------------|
| Batch scheduler runs | `processExpiredPostingPriorities` finds expired Active postings, closes them, then processes |
| Single posting triggered | `processPostingPriorities` closes the posting if Active+expired before processing |
| Manual cancellation | `CjbtService.cancelPosting` sets status to 'Cancelled' (different from close) |

**Close is always coupled to priority processing** — there is no standalone "close posting" job.

### What "Close" Means

- Posting status changes from `Active` to `Closed`
- `statusDate` is set to the processing timestamp
- Priority processing begins immediately after
- Bids submitted after the close time are excluded from processing

---

## 3. Award Processing Service (AwardFilled + EC Trigger)

**Service Path:** `/api/award-fill`  
**File:** `srv/AwardProcessingService.js` + `srv/lib/shared/award-lifecycle.js`  
**Role:** `PriorityProcessor`

### Entry Points

| Action | Purpose | Trigger |
|--------|---------|---------|
| `processDueAwardReportDates` | Process awards reaching their Report Date | External scheduler |
| `processAwardFill` (simulation) | Preview which awards would be filled | Manual |

### Processing Flow

```
1. Find AwardOffers where:
   - reportDate <= asOf (due or past due)
   - allocationStatus = 'Active'
   - status NOT in (Declined, Rescinded, Cancelled, Completed)
   - ecTriggeredAt is NULL (not yet triggered)

2. For each due award:
   a. Validate transition: current awardDispositionStatus can reach
      AwardFilled (status 2) per NextAvailableAwardDispositions table
   b. Validate: an active allocated Requisition exists

3. Update Award:
   - status = 'AwardFilled'
   - awardDispositionStatus = 2
   - requisition_ID (from allocation)
   - ecTriggerStatus = 'PENDING'

4. Update linked Requisition:
   - status from AwardDispositions.ReqStat mapping
   - requisitionStatusCode / requisitionStatusReasonCode
   - awardDispositionStatus = 2

5. Trigger CPI Position Update (I0274):
   - Calls /PositionUpdate via BTP destination (capm-is-oauth-api)
   - Sends employee/position/requisition/award details to SuccessFactors EC
   - On success: ecTriggerStatus = 'SUCCESS', bid.disposition = 'Awarded'
   - On failure: ecTriggerStatus = 'ERROR' (retried on next run since ecTriggeredAt stays null)

6. Return summary: found, processed, errors, details
```

### Retry Mechanism

Awards that fail the EC trigger remain with `ecTriggeredAt = NULL` and `ecTriggerStatus = 'ERROR'`. On the next scheduler run, they will be picked up again because the filter requires `ecTriggeredAt` to be null.

### Report Date Validation

- Report Date must be between today and 11 business days from today
- Cannot be in the past (unless admin override)
- Validated via `validateAwardReportDate()` in `award-lifecycle.js`

---

## 4. URA (ReleasedURA) — No Automated Interface

### What Is ReleasedURA?

`ReleasedURA` is a requisition status indicating the position has been released to an Unrestricted Release Area (open market). It is one of the "closed" statuses — once set, the requisition is considered finalized.

### How It Gets Set

**Manual process via CJBT UI** — NOT triggered by any CPI integration or scheduled job.

The flow:
1. CJBT Staffing user processes an Award Disposition on a requisition
2. The selected Award Disposition row in the `AwardDispositions` table has `SetURADtInd = 'Y'`
3. The associated `ReqStat` on that disposition maps to the `ReleasedURA` requisition status
4. The `updateRequisitionBidCode` action on `CjbtService` applies the status transition
5. The requisition's `requisitionStatusCode` is updated to the code that maps to `ReleasedURA`

### Effects of ReleasedURA

- Requisition is treated as "closed" (same as Closed/Cancelled):
  - Hiring leader is snapshotted from position manager
  - No further bid processing or posting creation
- Shows in the `UraReportView` for reporting
- Appears in the Bypass Report filtering context

### URA Report View

```sql
-- db/report-views.cds
entity UraReportView as select from db.Requisitions {
  key ID,
      primaryPosition.positionTitle as jobTitle,
      requisitionId as reqNumber,
      primaryPosition.headquarter.description as headquarters,
      contractSection,
      reason
}
where status = 'ReleasedURA' and isDeleted = false;
```

---

## Summary: Scheduler Configuration Required

| Service | Endpoint | Recommended Schedule |
|---------|----------|---------------------|
| Priority Processing (batch) | `POST /api/bid-priority/processExpiredPostingPriorities` | Nightly (after posting close times) |
| Award Processing | `POST /api/award-fill/processDueAwardReportDates` | Nightly (checks report date <= today) |

Both services are idempotent and safe to run multiple times — they skip already-processed records.
