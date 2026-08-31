# Orphan & Test Code Audit

Items flagged for removal or cleanup before production.

---

## P0 — Must Remove

### 1. TEST ONLY service actions on CjbtService
- **`srv/CjbtService.cds`** — CDS action declarations under `// ─── TEST ONLY: delete before production ───`
- **`srv/CjbtService.js`** — Handler implementations

| Action | Purpose |
|--------|---------|
| `_testCpiPositionUpdate` | Manually trigger CPI I0274 position update |
| `_testCpiRequisition` | Manually trigger CPI I0287 requisition trigger |
| `_testAssessmentEligibility` | Manually fetch assessment eligibility |
| `_testAssessmentMetadata` | Fetch assessment service $metadata |
| `_testPositiveDiscipline` | Manually trigger I0286 Sodales Positive Discipline fetch (hardcoded/param LAN IDs) |
| `_testResolveCpiDestination` | Diagnostic: resolve CPI destination + report token status |

All expose internal integration triggers/diagnostics as callable service actions. Remove all six (CDS declarations + JS handlers) before production.

---

### 2. Hardcoded test email type override in Email Preview
- **`srv/CjbtService.js`** ~line 345–348

```javascript
/// Anik- test Mode
mapping.EmailType = 'ADA' ;
 mapping.EmailEnabled = true;
///
```

Overrides the email type/enabled flag for every preview call. Must be removed.

---

### 3. Hardcoded `'EMP04'` fallback + commented-out null guard (WorkflowService)
- **`srv/WorkflowService.js`** ~line 187–192

```javascript
// TEST MODE
// if (!approverRecord) {
//   return req.error(404, 'Approver not found.');
// }
const approverId = approverRecord.employeeId || 'EMP04'; /// TEST
```

The real null guard is commented out; hardcoded fallback silently assigns a test employee as approver.

---

## P1 — Should Remove

### 4. Debug `console.log` in approval flow
- **`srv/lib/handlers/requisition.js`** ~line 451, 453

```javascript
console.log('[SendToApproval] Current user:', currentUser);
console.log('[SendToApproval] Employee lookup result:', JSON.stringify(supervisorEmployeeId));
```

Logs user identity and employee lookup data to stdout.

---

### 5. `test-direct.html`
- **`app/bidconnect-admin/webapp/test-direct.html`**

Standalone test page that bootstraps SAPUI5 and renders the admin view directly. Should not be deployed.

---

### 6. `document-store.js` — Entire module is stubs
- **`srv/lib/shared/document-store.js`**

All 3 functions (`uploadDocument`, `getDocumentUrl`, `deleteDocument`) are TODOs with commented-out implementation and `console.log` placeholders. Either implement or remove if not needed yet.

---

## P2 — Cleanup

### 7. Frontend debug `console.log` statements
- **`app/bidconnect-requisition-search/webapp/ext/controller/BidDetail.controller.js`** — Multiple console.logs in email preview/send operations

---

### 8. `console.log` in workflow.js
- **`srv/lib/shared/workflow.js`** ~line 50

```javascript
console.log('[Workflow] Approval workflow triggered:', instanceId);
```

Should use `cds.log` (LOG) like the rest of the service.

---

### 9. `console.log` in document-store.js
- **`srv/lib/shared/document-store.js`** — lines 48, 75, 88

Placeholder console.logs in stub functions.

---

### 10. `_test` exports on modules
| File | Exports |
|------|---------|
| `srv/lib/handlers/requisition.js` | 6 internal functions |
| `srv/lib/handlers/bid-action.js` | Multiple validator functions |
| `srv/lib/shared/award-lifecycle.js` | 2 internal functions |
| `srv/AwardProcessingService.js` | `asBoolean`, `normalizedAsOf` |
| `srv/PriorityProcessingService.js` | 14 internal functions |

These expose internals for unit testing. Consider guarding with `NODE_ENV !== 'production'` or using a proper test utility pattern.

---

## P3 — Review / Verify

### 11. `.env` / `.env copy` test values
- **`.env`** lines 2–3: `TEST_PERNR=EMP01`, `TEST_EMAIL=a@company.com`
- **`.env copy`** — same values

Ensure these files are excluded from deployment pipeline (check `.gitignore` and MTA build).

---

### 12. ~~Test identity fallback in candidate.js~~ (FIXED)
- **`srv/lib/handlers/candidate.js`** ~line 75–102

Removed `BIDCONNECT_ALLOW_TEST_IDENTITY` bypass. Test PERNR now only works in non-production (`NODE_ENV !== 'production'`).

---

### 13. Admin test data upload feature
- **`srv/AdminService.js`** ~line 402–466 — Defines test data upload configs
- **`app/bidconnect-admin/webapp/controller/Main.controller.js`** ~line 2118+ — UI for test data management

Deliberate admin feature but allows bulk data manipulation. Ensure admin app access is properly restricted in production.

---

### 17. BidCodes ID generation via max+1 (ACCEPTED RISK)
- **`htr_e0006_bidconnect_db/srv/BidConnectDataService.js`** — `before('CREATE', 'BidCodes')`

`BidCodeId` and `ID` are generated as `max + 1`. Two concurrent creates could read the same max and collide.

**Decision:** Accepted. BidCodes is master/reference data created rarely by admins, so concurrent creation is not a practical concern. The `@assert.unique.bidCodeId` constraint is the safety net — a rare concurrent collision fails cleanly with a constraint error rather than corrupting data.

**Rejected alternative:** A DB sequence would be the concurrency-correct pattern but is over-engineering for this low-volume, integer-keyed legacy table, and sequences are not supported under SQLite (local dev). UUID keys are not viable because `BidCodeId` is a numeric business key referenced throughout the codebase and integrated with source data.

---

## Dereferenced Code (kept for reference)

### Old CPI integration — manual token logic (replaced by SAP Cloud SDK destination)

Previously in `srv/lib/shared/cpi-integration.js`. Replaced with `executeHttpRequest({ destinationName })` which lets the BTP destination service handle OAuth2 token acquisition automatically.

```javascript
const axios = require('axios');
const TOKEN_PATH = '/v1/GenerateToken';

let cachedToken = null;
let tokenExpiresAt = 0;

/**
 * Reads destination config from BTP Destination Service.
 * Destination URL should be the API Management base URL.
 */
async function getDestinationConfig() {
  const { getDestination } = require('@sap-cloud-sdk/connectivity');
  const dest = await getDestination({ destinationName: CPI_DESTINATION });
  if (!dest) throw new Error(`Destination ${CPI_DESTINATION} not found.`);
  return dest;
}

async function getApimToken(dest) {
  const now = Date.now();
  if (cachedToken && now < tokenExpiresAt) return cachedToken;

  const baseUrl = String(dest.url || '').replace(/\/+$/, '');
  const tokenUrl = baseUrl + TOKEN_PATH;
  const clientId = dest.username || dest.clientId;
  const clientSecret = dest.password || dest.clientSecret;

  if (!clientId || !clientSecret) {
    throw new Error('Destination missing OAuth credentials (clientId/clientSecret).');
  }

  const response = await axios.post(tokenUrl, 'grant_type=client_credentials', {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    auth: { username: clientId, password: clientSecret }
  });

  const data = response.data;
  cachedToken = data.access_token || data.token || data.accessToken;
  if (!cachedToken) throw new Error('Token endpoint returned no access_token.');
  const expiresIn = Number(data.expires_in || data.expiresIn || 1800);
  tokenExpiresAt = now + (expiresIn - 60) * 1000;
  LOG.info('APIM token acquired, expires in', expiresIn, 'seconds');
  return cachedToken;
}

// Usage (old pattern):
// const dest = await getDestinationConfig();
// const token = await getApimToken(dest);
// const baseUrl = String(dest.url || '').replace(/\/+$/, '');
// const response = await axios.post(baseUrl + API_PATH_I0287, payload, {
//   headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
//   timeout: 30000
// });
```

**Prerequisite:** The `capm-is-oauth-api` destination in BTP must be configured with authentication type `OAuth2ClientCredentials` (token URL, client ID, client secret) so the SDK handles token exchange automatically.

---

## Future Considerations

### 14. Report data should use EmployeeSnapshots (not live Employee/Position)

After a posting closes, the priority processing service creates `EmployeeSnapshots` capturing the exact employee/position/bid state at evaluation time. The current report CDS projections expand live associations (`employee.legalLastName`, `position.positionTitle`, etc.) which reflect **current** data — not the state at the time of the bid/award.

**Ideal approach:** Reports (Bypass, Withdrawn, Job Award) should resolve employee and position details from `EmployeeSnapshots` linked via the bid's priority run, not from live `Employees`/`Positions` entities. This ensures:
- Employee name, HQ, job code reflect what was true when the bid was processed
- Position title/department reflect the posted version, not subsequent changes
- Historical accuracy for compliance/audit purposes

**Impact:** Requires changing the CDS projection source from `db.BidSubmissions` (with live association expand) to a custom handler that:
1. Reads the bid submissions (filtered by disposition)
2. Looks up the corresponding `EmployeeSnapshots` via `BidPriorityEvaluations.snapshot_ID`
3. Returns snapshot-captured employee/position fields instead of live data

**Priority:** Medium — current approach works for MVP but should be addressed before production if historical accuracy is required for union reporting.

---

### 15. URA Report — filter logic for "no qualified bidder"

The URA (No Qualified Bidder) report currently filters by `status = 'ReleasedURA'`. The actual business logic should verify that the requisition's postings received zero qualified bids (all bids were bypassed/withdrawn/not-selected). The commented code in `ReportService.js` outlines the approach.

---

### 16. Report CDS projections — $expand delegation risk

The report service uses dot-notation in CDS projections (`position.positionTitle`, `employee.legalLastName`) to expand associations on the remote service. This relies on the remote CAP `BidConnectDataService` fully supporting `$expand` across these associations. If any association is not navigable on the remote, the projection will return null for those fields.

**Mitigation:** If $expand fails for specific associations, fall back to the enrichment pattern (parallel reads in the handler) for those fields only.
