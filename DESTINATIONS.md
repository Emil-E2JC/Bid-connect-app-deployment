# BidConnect — Destinations

## 1. Destinations Created by Bidconenct (BidConnect App - htr_e0006_bidconnect_app)



| Name | URL | Auth Type | Additional Properties |
|------|-----|-----------|----------------------|
| `capm-bidconnect-api` | `~{srv-api/srv-url}`  | NoAuthentication | `HTML5.DynamicDestination: true`, `HTML5.ForwardAuthToken: true` |
| `capm-bidconnect-bpa-api` | `https://pge-workstream-dev-dev-htr-e0006-bidconnect-app-srv.cfapps.us11.hana.ondemand.com` | OAuth2ClientCredentials | `HTML5.DynamicDestination: true`, `sap.applicationdevelopment.actions.enabled: true`, `sap.build.usage: CAP`. Client ID: `sb-htr_e0006_bidconnect_app-...` Token URL: `https://<subdomain>.authentication.us11.hana.ondemand.com/oauth/token` |
| `capm-bidconnectdb-api` | `~{srv-api/srv-url}`  | OAuth2UserTokenExchange | `HTML5.DynamicDestination: true`, Token Service URL: DB app's XSUAA token endpoint |

## 2. Destinations Reused from Other Apps / Manually Created

Created manually in BTP Cockpit — consumed by this BidConnect App app:

| Name | URL | Auth Type | Additional Properties | Used By |
|------|-----|-----------|----------------------|---------|
| `capm-oauth-api` | `https://pge-workstream-dev-dev-htr-assessmenteligibilitytables-srv.cfapps.us11.hana.ondemand.com` | OAuth2UserTokenExchange | — | `srv/lib/shared/assessment-service.js` — Assessment/eligibility data |
| `capm-xecm-api` | `https://otcs.g126-test.opentext.cloud` | NoAuthentication (OTCSTicket in code) | — | `srv/lib/shared/document-store.js` — Resume upload/download |
| `sap_process_automation_service` | `https://<spa-api>.cfapps.us11.hana.ondemand.com` | OAuth2ClientCredentials | — | `srv/lib/shared/workflow.js` — Trigger SBPA requisition approval workflow |
| `capm-is-oauth-api` | `https://<integration-suite-url>` | OAuth2ClientCredentials | — | `srv/lib/shared/cpi-integration.js` — Push Position/Requisition updates to CPI iFlows |


## How Destinations Are Consumed in Code

| Destination | Config Location | Code Reference |
|-------------|----------------|----------------|
| `capm-bidconnectdb-api` | `.cdsrc.json` → `[production].credentials.destination` | All services via `getDb()` → remote OData delegation |
| `capm-oauth-api` | Hardcoded in `assessment-service.js` | `executeHttpRequest({ destinationName: 'capm-oauth-api' })` |
| `capm-xecm-api` | `.cdsrc.json` → `[production].credentials.destination` | `executeHttpRequest(getDestination())` in `document-store.js` |
| `sap_process_automation_service` | Hardcoded in `workflow.js` | `executeHttpRequest({ destinationName: 'sap_process_automation_service' })` |
| `capm-is-oauth-api` | Hardcoded in `cpi-integration.js` | `executeHttpRequest({ destinationName: 'capm-is-oauth-api' })` |
| `capm-bidconnect-api` | MTA auto-created | App Router routes UI OData calls to this app's srv |
| `capm-bidconnect-bpa-api` | Created in BTP Cockpit | SBPA uses this to call back to WorkflowService (inbound) |

---

## Integration Points

| Integration | Direction | Protocol | Destination Used | Description |
|-------------|-----------|----------|-----------------|-------------|
| BidConnect App → DB Service | Outbound | OData V4 | `capm-bidconnectdb-api` | All entity CRUD |
| CPI → BidConnect App | Inbound | OData V4 POST | (CPI uses service key — client credentials from BidConnect App's XSUAA) | Employee & Position master data push |
| BidConnect App → SBPA | Outbound | REST | `sap_process_automation_service` | Trigger approval workflow |
| SBPA → BidConnect App | Inbound | REST callback | `capm-bidconnect-bpa-api` (SBPA uses this to reach us) | Approval/rejection updates |
| BidConnect App → OpenText | Outbound | REST | `capm-xecm-api` | Resume upload/download |
| BidConnect App → Assessment | Outbound | OData V4 GET | `capm-oauth-api` | Qualification + test result lookup |
| BidConnect App → CPI | Outbound | REST | `capm-is-oauth-api` | Position/requisition updates to SF/EC |

## Security

| Layer | Mechanism | Description |
|-------|-----------|-------------|
| Authentication | XSUAA / IAS | JWT token validation for all service endpoints |
| Authorization | AMS | Policy-based role evaluation |
| Token Forwarding | `HTML5.ForwardAuthToken: true` | App Router forwards user JWT to BidConnect App |
| OpenText Auth | OTCSTicket | Service account credentials in .cdsrc.json / destination |
| Offer Response | Signed JWT | Email links with signed tokens for accept/decline |

### Destination Security Mechanisms

| Destination | Auth Mechanism | Token Type | Scope/Purpose |
|-------------|---------------|------------|---------------|
| `capm-bidconnect-api` | ForwardAuthToken | User JWT (passthrough) | App Router → BidConnect App, no extra auth call |
| `capm-bidconnectdb-api` | OAuth2UserTokenExchange | User JWT → exchanged for DB-scoped token | BidConnect App → DB, exchanges token per user session (cached) |
| `capm-bidconnect-bpa-api` | OAuth2ClientCredentials | M2M token (client_id + secret) | SBPA → BidConnect App callback, technical user with WorkflowUser scope |
| `capm-is-oauth-api` | OAuth2ClientCredentials | M2M token (client_id + secret) | BidConnect App → CPI iFlows, technical user |
| `capm-oauth-api` | OAuth2UserTokenExchange | User JWT → exchanged for assessment-scoped token | BidConnect App → Assessment Eligibility service |
| `capm-xecm-api` | NoAuthentication (OTCSTicket in code) | Custom token (POST /cs/cs/api/v1/auth) | BidConnect App → OpenText, service account credentials managed in .cdsrc.json |
| `sap_process_automation_service` | OAuth2ClientCredentials | M2M token (client_id + secret) | BidConnect App → SBPA, trigger workflow |
| CPI → BidConnect App (no destination) | Service Key (client credentials) | M2M token from BidConnect App's XSUAA | CPI calls IntegrationService directly with IntegrationUser scope |

