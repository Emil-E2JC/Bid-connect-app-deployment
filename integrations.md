# CPI Integrations

## I0287 — Requisition Trigger (`/HTR_I0287_RequisitionTrigger`)

**Purpose:** Sends requisition/position details to CPI when a bid is awarded with How Filled = 15.

**Destination:** `capm-is-oauth-api`

### When It Fires

The I0287 call triggers **immediately** during bid award processing when `howFilled === '15'`.

| Trigger Point | File | Condition |
|---------------|------|-----------|
| Award a bid (`onAwardBid`) | `srv/lib/handlers/bid-action.js` | Award offer has `howFilled = 15` |
| Save award offer (`onSaveAwardOffer`) | `srv/lib/handlers/bid-action.js` | Award offer has `howFilled = 15` |
| Test action (`_testCpiRequisition`) | `srv/CjbtService.js` | Manual trigger (delete before production) |

### Payload

| Field | Source |
|-------|--------|
| `staffConsultant` | Requisition → staffing consultant email or name |
| `positionId` | Award → position or requisition primary position |
| `reqId` | Requisition ID |
| `overdriveVehicleRatio` | Requisition field |
| `city` | Location description |
| `postalCode` | Location code |
| `relocationEligible` | Hardcoded `'N'` |
| `jobCategory` | Position job family or job code |
| `internalJobDescriptionHeader` | Requisition posting description or position title |
| `internalJobDescription` | Requisition desired qualifications |
| `externalJobDescriptionHeader` | Same as internal header |
| `externalJobDescription` | Same as internal description |

### Error Handling

- Retries: 3 attempts with exponential backoff (1s base, factor 2)
- Timeout: 30 seconds
- On failure: returns error to the calling action, which surfaces it to the user via `req.error()`

---

## I0274 — Position Update (`/PositionUpdate`)

**Purpose:** Triggers Employee Central (EC) position update when an award reaches AwardFilled status.

**Destination:** `capm-is-oauth-api`

### When It Fires

Unlike I0287, the I0274 call is **deferred** — it does not fire at award time. Per design decision DB-047, the EC trigger is governed by the AwardFilled transition driven by Report Date.

| Trigger Point | File | Condition |
|---------------|------|-----------|
| Nightly batch (`processDueAwardReportDates`) | `srv/lib/shared/award-lifecycle.js` | Award has `reportDate <= today`, `allocationStatus = Active`, not terminal, `ecTriggeredAt` is null |
| Manual CJBT transition (`transitionAwardStatus`) | `srv/lib/handlers/requisition.js` | Award status transitions into `AwardFilled` |
| Test action (`_testCpiPositionUpdate`) | `srv/CjbtService.js` | Manual trigger (delete before production) |

### Nightly Batch Logic (`AwardProcessingService` at `/api/award-fill`)

Awards are eligible when:
1. `reportDate <= today` (report date has arrived)
2. `allocationStatus === 'Active'`
3. Status is NOT terminal (Declined, Rescinded, Cancelled, Completed)
4. `ecTriggeredAt` is null (hasn't already been triggered)
5. Award disposition allows transition to AwardFilled (validated against `NextAvailableAwardDispositions`)

On success: `ecTriggerStatus = 'SUCCESS'`, `ecTriggeredAt` is timestamped.
On failure: `ecTriggerStatus = 'ERROR'`, `ecTriggeredAt` stays null so it retries on next run.

### Payload

| Field | Source |
|-------|--------|
| `Employee_ID` | Bid submission employee |
| `PositionID` | Award or requisition primary position |
| `Reqs_ID` | Requisition ID |
| `HQ` | Award HQ code or position HQ |
| `AwardStatus` | Award status |
| `EffectiveStartDate` | Award report date (YYYY-MM-DD) |
| `BidAction` | Award bid action |
| `BIdreason` | Award bid reason |
| `PayscaleLevel` | Award pay scale level |
| `BaseSalary` | Award pay rate (2 decimal places) |
| `workschedule` | Requisition work schedule |
| `GoldCircle` | Employee ESC gold circle flag (`Y`/`N`) |

### Precondition

The function enforces that `award.status === 'AwardFilled'` before making the call. If the status is anything else, it returns a 409 error without calling CPI.

### Error Handling

- Same as I0287: 3 retries, exponential backoff, 30s timeout
- Results tracked on the `AwardOffers` record: `ecTriggerStatus`, `ecTriggeredAt`, `ecTriggerMessage`, `ecCorrelationId`

---

## I0286 — Sodales Positive Discipline Feed (`/PositivDiscipline`)

**Purpose:** Retrieves active Positive Discipline (PD) records for employees from Employee Central (EC), exposed via SAP Integration Suite (APIM). Used to populate bidder Positive Discipline detail on the CJBT Bidder Details screen.

**Destination:** `capm-is-oauth-api` (path overridable via `PD_API_PATH`, default `/PositivDiscipline`)

### When It Fires

The I0286 call fires when a **Posting closes** during priority processing. All bidders on the posting are resolved to their LAN IDs and fetched in a single call, then the results refresh the local `EmployeeActivePD` table.

| Trigger Point | File | Condition |
|---------------|------|-----------|
| Posting close (`processOnePosting`) | `srv/PriorityProcessingService.js` | Posting transitions to `Closed`; not simulation mode |
| Test action (`_testPositiveDiscipline`) | `srv/CjbtService.js` | Manual trigger (delete before production) |

### Multiple Employees Per Call

The endpoint accepts multiple employee LAN IDs in one call. Two forms are supported:

- **Query parameter (default):** `/PositivDiscipline?Employee_LAN_ID=AMFG,AWD7,AVE2&PD_Status=Active&$format=json`
- **Request body:** `{ "Employee_LAN_IDs": ["AMFG","AWD7"], "PD_Status": "Active", "PD_Posting_Date": "2025-08-01" }` (set `PD_USE_REQUEST_BODY=true`)

`PD_Status=Active` is always sent so only active discipline records are fetched.

### Request

| Setting | Value |
|---------|-------|
| Method | GET (query form) / POST (body form) |
| Accept | `application/json` |
| Filter | `PD_Status=Active`, optional `PD_Posting_Date` |

### Response Mapping (EC_API → `EmployeeActivePD`)

| API field | Stored column |
|-----------|---------------|
| `Employee_LAN_ID` | resolved to `employee_employeeId` |
| `PD_Record_Tracking` | `pdCode`, `recordTracking` |
| `PD_Category` + `PD_Level` | `description` (combined) |
| `PD_Issue_Date` | `startDate` |
| `PD_Expiry_Date` | `endDate` |
| `PD_Status` | `status` |
| `PD_Category` | `category` |
| `PD_Level` | `level` |
| `PD_Subcategory` | `subcategory` |
| `Functional_Area` | `functionalArea` |
| `Created_by_LAN_ID` | `createdByLanId` |

Response parsing handles OData v2 (`d.results` / `d`), OData v4 (`value`), and plain array JSON shapes.

### Persistence

`syncPositiveDisciplineForEmployees` refreshes `EmployeeActivePD` for the posting's bidders: existing rows for those employees are removed, then the freshly fetched active records are inserted. The Bidder Details screen reads from `EmployeeActivePD` (never live from the API).

### Error Handling

- Non-blocking: a PD fetch/sync failure is logged and swallowed so it never fails priority processing.
- Timeout: 30 seconds.

---

## Shared Configuration

| Setting | Value |
|---------|-------|
| Destination | `capm-is-oauth-api` |
| Auth | OAuth2 + APIM Token (via BTP Destination Service) |
| Timeout | 30,000 ms |
| Retries | 3 (backoff: 1s, factor 2) |
| Implementation | `srv/lib/shared/cpi-integration.js` |
