# BidConnect Application (htr_e0006_bidconnect_app)

SAP CAP application implementing the Union Job Bid System for PGE.

## Development Setup

### Local Development (BAS)

```bash
# Standard watch (uses .cdsrc.json [development] profile)
cds watch

# Watch with specific UI app
cds watch --open htr.e0006.bidconnect.candidate/webapp/index.html
```

### Hybrid Mode (local code + CF services)

```bash
# Bind CF destination service for local use
cds bind -2 htr_e0006_bidconnect_app-destination

# Bind XSUAA if needed
cds bind -2 htr_e0006_bidconnect_app-uaa

# Run in hybrid mode
cds watch --profile hybrid
```

### CF Deployment

```bash
# Build and deploy
npm run build
npm run deploy

# Set environment variables on CF
cf set-env htr_e0006_bidconnect_app-srv XECM_PARENT_NODE_ID 359144
cf set-env htr_e0006_bidconnect_app-srv ENABLE_EMAIL false
cf restage htr_e0006_bidconnect_app-srv
```

### Environment Variables (.env for local / cf set-env for CF)

| Variable | Description | Default | Required |
|----------|-------------|---------|----------|
| `DEST_BIDCONNECTDB` | BTP destination name for DB module OData service | `capm-bidconnectdb-api` | No |
| `DEST_CPI` | BTP destination name for CPI Integration Suite | `capm-is-oauth-api` | No |
| `DEST_OPENTEXT` | BTP destination name for OpenText xECM | `capm-xecm-api` | No |
| `DEST_ASSESSMENT` | BTP destination name for Assessment Eligibility service | `capm-oauth-api` | No |
| `DEST_WORKFLOW` | BTP destination name for SAP Build Process Automation | `sap_process_automation_service` | No |
| `XECM_PARENT_NODE_ID` | OpenText root folder node ID for resume uploads | — | Yes |
| `ENABLE_EMAIL` | Set to `true` to enable email delivery (log/file/send). Preview still works when disabled. | `false` | No |
| `EMAIL_TRANSPORT` | `file` to dump emails as HTML files locally | — | No |
| `APP_ROUTER_URL` | Base URL for generating offer accept/decline links in emails | — | Yes (prod) |
| `OFFER_TOKEN_SECRET` | Secret for signing offer response tokens | — | Yes (prod) |

> **Note:** Destination names can differ between environments (DEV/QA/PROD). Override them via `cf set-env` or `.env` without changing code. If a `DEST_*` variable is not set, the hardcoded default in the code is used.
>
> **DB Module destination** (`capm-bidconnectdb-api`) is configured in `.cdsrc.json` under `[production].credentials.destination`. To override at runtime without editing config, use the CDS env convention:
> ```bash
> cf set-env htr_e0006_bidconnect_app-srv CDS_REQUIRES_HTR_E0006_BIDCONNECT_SERVICE_BIDCONNECTDATASERVICE_CREDENTIALS_DESTINATION <your-dest-name>
> ```

### OpenText xECM Configuration (.cdsrc.json)

```json
"capm-xecm-api": {
  "kind": "rest",
  "[development]": {
    "credentials": {
      "url": "https://your-opentext-host.com",
      "username": "BidConnectUser",
      "password": "..."
    }
  },
  "[production]": {
    "credentials": {
      "url": "https://your-opentext-host.com",
      "username": "BidConnectUser",
      "password": "..."
    }
  }
}
```

For production with BTP destination:
```json
"[production]": {
  "credentials": {
    "destination": "capm-xecm-api"
  }
}
```

---

## Integration Components

### HTR_EA_E0199 — Assessment Eligibility Integration

Fetches employee assessment/test results from the Assessment Eligibility OData service (destination: `capm-oauth-api`) and displays them in the CJBT Bidder Details page.

**Flow:**
1. Bid → Posting → `jobCode` (the job being bid on)
2. `HtrE0067JobQualification` where `jobClassification = jobCode` → list of required `qualId`s
3. `HtrE0067TredTsttyp` where `qualificationId` in qualIds → list of required `testTypeId` + `testName`
4. `HtrE0067TredReslts` where `pernr = employeeId` AND `testTypeId` in required types → actual test results
5. Display: one row per required test type, filled with employee's result if available, empty if not

**Remote Entities Used (destination: capm-oauth-api):**
| Entity | Purpose |
|--------|---------|
| `HtrE0067JobQualification` | Maps job classification → required qualification IDs |
| `HtrE0067TredTsttyp` | Maps qualification ID → test type ID + test name |
| `HtrE0067TredReslts` | Employee test results (pernr, testTypeId, testDate, passFail, testMemo) |

**Files:**
- `srv/lib/shared/assessment-service.js` — Service client (fetchRequiredQualifications, fetchTestTypesForQualifications, fetchResultsForEmployee)
- `srv/lib/handlers/bid-extra-info.js` — Resolves posting jobCode, calls assessment-service, maps results into Bidder Details response
- `app/bidconnect-requisition-search/webapp/ext/view/BidDetail.view.xml` — Assessment Results table in UI

**Behavior:**
- Required assessments are driven by the posting's jobCode (not hardcoded)
- Displays one row per required test type for the job
- If the employee has a result for a test type, those values (pass/fail, date, assessor, remarks) are shown
- If no result exists for a required type, the row appears with empty values
- Uses BTP destination `capm-oauth-api` with OAuth authentication
- Fault-tolerant: if the service is unavailable, empty rows are shown without blocking the page

**Test Endpoints (CJBT service, delete before production):**
- `POST /odata/v4/cjbt/_testAssessmentEligibility` — Fetches all records from HtrE0067TredReslts (no filters)
- `POST /odata/v4/cjbt/_testAssessmentMetadata` — Returns raw $metadata XML from the remote service

### OpenText xECM — Resume Upload/Download

Uploads candidate resumes to OpenText Content Server during bid submission and downloads on demand.

**Flow (Upload):**
1. Candidate submits bid with resume → `submitBid` action creates ResumeAttachments record
2. UI does `PUT /odata/v4/candidate/ResumeAttachments(<id>)/content` with file binary
3. CAP handler uploads to OpenText via `POST /cs/cs/api/v2/nodes` (multipart)
4. Stores returned `objectId` in `ResumeAttachments.storagePath`

**Flow (Download):**
1. UI requests `GET /odata/v4/candidate/ResumeAttachments(<id>)/content`
2. CAP handler reads `storagePath` (objectId) → calls `GET /cs/cs/api/v1/nodes/<id>/content`
3. Returns file as stream to browser

**Files:**
- `srv/lib/shared/document-store.js` — OpenText client (authenticate, upload, download, list, delete)
- `srv/CandidateService.js` — PUT handler (upload) + READ handler (download stream)
- `srv/CjbtService.js` — `downloadResume` action for CJBT bid detail
- `srv/lib/handlers/leader-position.js` — `getLeaderReviewResume` for leader view

**Authentication:**
- POST `/cs/cs/api/v1/auth` with username/password → returns OTCSTicket
- All subsequent calls use `OTCSTicket` header
- Credentials in `.cdsrc.json` (dev) or BTP destination (production)


---

### Hiring Leader Resolution (Position Manager)

**Business Rule:** `Position.manager` and `Requisitions.hiringLeader` represent the same person. Since Position data is updated by CPI interface (and may change after requisition creation), the effective hiring leader must always reflect the **current** position manager until the requisition is closed.

**Design:**

| Requisition Status | Effective Hiring Leader | Source |
|---|---|---|
| Open (Draft, Submitted, Approved, Open, Hold, MoreInfoRequested) | Current `Position.manager` | Read-time resolution from position |
| Closed (Closed, Cancelled, ReleasedURA) | Stored `Requisitions.hiringLeader` | Snapshotted at close time |

**Implementation Plan:**

1. **Read-time resolution** — In LeaderService and CjbtService, when reading requisitions that are NOT closed: override/enrich `hiringLeader` with `primaryPosition.manager` from the linked position.

2. **Snapshot at close** — When requisition status transitions to Closed/Cancelled/ReleasedURA: copy current `Position.manager` into `Requisitions.hiringLeader` as permanent record.

3. **Leader scoping** — LeaderService "my requisitions" filter must check: `Requisitions.hiringLeader = currentUser` OR `Position.manager = currentUser` (for non-closed requisitions where hiringLeader may not yet be synced).

4. **Workflow** — Approval workflow trigger should resolve the effective leader from position.manager (not stored hiringLeader) for active requisitions.

**Why:**
- CPI can update Position.manager at any time (new manager assignment)
- Active requisitions must always reflect the current manager
- Closed requisitions need a stable historical record (won't change if position gets new manager later)
- Avoids needing to sync hiringLeader on every CPI position update

**Impact Areas:**
- `srv/LeaderService.js` — before READ scoping for "my requisitions"
- `srv/lib/handlers/leader-position.js` — hiringLeader display enrichment
- `srv/lib/handlers/requisition.js` — snapshot on close transition
- `srv/CjbtService.js` — requisition display enrichment
- `srv/lib/shared/workflow.js` — leader resolution for approval triggers


---

## Future Changes — Pending Before Production

### Authentication & Authorization

1. **Enable `@requires` on all services** — Uncomment `@requires` annotations in all CDS service files (CandidateService, LeaderService, CjbtService, AdminService, IntegrationService, WorkflowService, PriorityProcessingService, ReportService)
2. **Enable `@requires` on DB service** — Uncomment in `BidConnectDataService.cds`
3. **Change DB destination auth** — Switch `capm-bidconnectdb-api` from `NoAuthentication + ForwardAuthToken` to `OAuth2UserTokenExchange`
4. **Switch to IAS/AMS** — Rename `mta_ias.yaml` → `mta.yaml`, update `.cdsrc.json` production auth to `"kind": "ias"`, update destination Token Service URLs to IAS endpoints
5. **DB app auth** — Change `package.json` auth from `"kind": "xsuaa"` to `"kind": "ias"` when switching

### Cleanup Before Production

6. **Remove test actions** — Delete `_testCpiPositionUpdate`, `_testCpiRequisition`, `_testAssessmentEligibility`, `_testAssessmentMetadata` from CjbtService.cds and CjbtService.js
7. **Remove debug logging** — Remove verbose `LOG.info` statements added during development (document-store.js, CandidateService.js resume handler)
8. **AuditLogs entity** — Either implement audit logging or remove the dead entity from DB schema
9. **BidCodes ID generation** — Change `max(ID) + 1` to DB sequence or UUID in DB app's `BidConnectDataService.js`

### Destination Changes for IAS

10. **No `xs-app.json` changes needed** — `"authenticationType": "xsuaa"` works with IAS in managed app router (Work Zone)
11. **Destination Token Service URLs** — Update from XSUAA token endpoint to IAS token endpoint when switching
12. **DB xs-security.json** — Has `granted-apps` configured for cross-app scope grants. Verify grants work with IAS trust model.

### Resume Upload

13. **Resume download streaming** — Current implementation returns `Readable` stream. Verify it works with CAP 9 streaming middleware in production (tested locally, needs CF validation with actual OpenText data)
14. **PUT handler storagePath persistence** — Verify `db.update(ResumeAttachments).set({ storagePath })` persists correctly to remote DB on CF (env var `XECM_PARENT_NODE_ID` must be set)
