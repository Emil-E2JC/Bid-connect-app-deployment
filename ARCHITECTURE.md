# BidConnect — Solution Architecture

## Overview

BidConnect is a Union Job Bid System built on SAP BTP using the Cloud Application Programming Model (CAP). It follows a headless BidConnect App (Backend-for-Frontend) architecture where the CAP application layer provides business logic and UI orchestration, while persistence is delegated to a separate database service.

## Architecture Pattern

```
┌─────────────────────────────────────────────────────────────────────────┐
│                        SAP Build Work Zone                               │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐    │
│  │ Union    │ │ Position │ │ Req      │ │ Admin    │ │ Report   │    │
│  │ Bids     │ │ Summary  │ │ Search   │ │ App      │ │ App      │    │
│  │ (Cand.)  │ │ (Leader) │ │ (CJBT)   │ │          │ │          │    │
│  └────┬─────┘ └────┬─────┘ └────┬─────┘ └────┬─────┘ └────┬─────┘    │
│       │             │            │             │             │          │
└───────┼─────────────┼────────────┼─────────────┼─────────────┼──────────┘
        │             │            │             │             │
        ▼             ▼            ▼             ▼             ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    Managed App Router (HTML5 Repo)                       │
│         Routes UI requests + proxies OData calls to CAP srv             │
└─────────────────────────────────────┬───────────────────────────────────┘
                                      │
                                      ▼
┌─────────────────────────────────────────────────────────────────────────┐
│              BidConnect BidConnect App — CAP Node.js Application                    │
│                     (htr_e0006_bidconnect_app-srv)                       │
│                                                                         │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐     │
│  │ Candidate   │ │ Leader      │ │ CJBT        │ │ Admin       │     │
│  │ Service     │ │ Service     │ │ Service     │ │ Service     │     │
│  └──────┬──────┘ └──────┬──────┘ └──────┬──────┘ └──────┬──────┘     │
│         │               │               │               │             │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐     │
│  │ Integration │ │ Workflow    │ │ Priority    │ │ Report      │     │
│  │ Service     │ │ Service     │ │ Processing  │ │ Service     │     │
│  └──────┬──────┘ └──────┬──────┘ └──────┬──────┘ └─────────────┘     │
│         │               │               │                             │
│  ┌──────────────────────────────────────────────────────────────┐     │
│  │                    Shared Libraries                           │     │
│  │  document-store │ workflow │ email │ assessment │ db │ utils │     │
│  └──────────────────────────────────────────────────────────────┘     │
└────────┬────────────────┬────────────────┬──────────────────┬─────────┘
         │                │                │                  │
         ▼                ▼                ▼                  ▼
┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│ BidConnect   │ │ Assessment   │ │ OpenText     │ │ SAP Build    │
│ DB Service   │ │ Eligibility  │ │ xECM         │ │ Process Auto │
│ (CAP/HANA)   │ │ (CAP/HANA)   │ │ (Content Svr)│ │ (SBPA)       │
│              │ │              │ │              │ │              │
│ Destination: │ │ Destination: │ │ Destination: │ │ Destination: │
│ capm-        │ │ capm-        │ │ opentext-    │ │ (workflow    │
│ bidconnectdb │ │ oauth-api    │ │ xecm         │ │  API)        │
│ -api         │ │              │ │              │ │              │
└──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘
                                                          │
         ┌────────────────────────────────────────────────┘
         ▼
┌──────────────┐
│ SAP Cloud    │
│ Platform     │
│ Integration  │
│ (CPI)        │
│              │
│ Employee &   │
│ Position     │
│ master data  │
│ from SF/EC   │
└──────────────┘
```

## Component Descriptions

### BTP Services

| Component | Type | Description |
|-----------|------|-------------|
| BidConnect BidConnect App (this app) | CAP Node.js | Business logic, authorization, UI orchestration. No local DB — all data proxied to DB service. |
| BidConnect DB | CAP Node.js + HANA Cloud | Persistence layer. Owns all entities (Employees, Positions, Requisitions, Bids, Awards, Config). |
| Assessment Eligibility | CAP Node.js + HANA Cloud | Separate app managing employee test/assessment data (TRED system migration). |
| HTML5 App Repository | BTP Service | Hosts the 5 Fiori UI applications (static files). |
| Managed App Router | BTP Service | Routes UI traffic, handles XSUAA token exchange, proxies OData to CAP. |
| XSUAA | BTP Service | OAuth2 authentication, JWT token issuance. |
| AMS | BTP Service | Policy-based authorization (role definitions in ams/dcl/). |
| Destination Service | BTP Service | Manages named destinations for outbound connectivity. |
| Connectivity Service | BTP Service | Cloud Connector access (if on-premise targets needed). |

### External Systems

| System | Type | Integration |
|--------|------|-------------|
| OpenText xECM (Content Server) | Document Management | Resume upload/download via REST API with OTCSTicket auth |
| SAP SuccessFactors / Employee Central | HR Master Data | Employee & Position data pushed via CPI iFlows |
| SAP Build Process Automation (SBPA) | Workflow | Requisition approval workflow (start, callback) |
| SAP Cloud Platform Integration (CPI) | Middleware | Orchestrates SF/EC → BidConnect data sync |

### UI Applications

| App | Template | Target Users | Service |
|-----|----------|-------------|---------|
| bidconnect-union-bids | FPM (Fiori Elements) | Union Employees | CandidateService |
| bidconnect-position-summary | FPM (Fiori Elements) | Hiring Leaders | LeaderService |
| bidconnect-requisition-search | FPM (Fiori Elements) | CJBT Staff | CjbtService |
| bidconnect-admin | Freestyle (SAPUI5 MVC) | Administrators | AdminService + PriorityService + AwardService |
| bidconnect-report | FPM (Fiori Elements) | Report Viewers | ReportService |

## Data Flow

### Bid Submission Flow
1. Candidate selects posting → `canSubmitBid` validates eligibility
2. Candidate uploads resume + submits → `submitBid` creates Bid + ResumeAttachment
3. UI PUTs file binary → CAP uploads to OpenText → stores objectId
4. Email notification logged (if ENABLE_EMAIL=true)

### Requisition Approval Flow
1. Leader creates requisition from position → saved as Draft
2. Leader submits for approval → triggers SBPA workflow
3. SBPA routes to approver → approval/rejection callback
4. Approved requisition → status = Open, ready for posting

### Priority Processing Flow
1. Posting closes → PriorityProcessingService triggered (batch)
2. For each bid: snapshots employee data, evaluates priority rules
3. Assigns priority codes (1A, 2B, etc.) based on rule engine
4. Results stored on BidSubmissions + EmployeeSnapshots

### Award Flow
1. CJBT processes bids → takes actions (Award, Bypass, etc.)
2. Award Offer created → linked to Bid + Requisition
3. Email sent to candidate (accept/decline via signed token link)
4. CPI triggered to update Position in SF/EC

## Deployment (MTA)

```
htr_e0006_bidconnect_app (MTA)
├── srv module (Node.js) → CF app: htr_e0006_bidconnect_app-srv
├── bidconnect-union-bids → HTML5 Repo
├── bidconnect-position-summary → HTML5 Repo
├── bidconnect-requisition-search → HTML5 Repo
├── bidconnect-admin → HTML5 Repo
├── bidconnect-report → HTML5 Repo
└── Resources:
    ├── XSUAA service instance
    ├── Destination service instance
    ├── HTML5 Apps Repo Host
    └── Connectivity service (if needed)
```

## Security Architecture

```
User → Work Zone → App Router → XSUAA (JWT) → CAP srv → AMS policy check
                                                    │
                                                    ▼
                                            Role evaluation:
                                            - cap.Candidate
                                            - cap.Leader
                                            - cap.CJBT
                                            - cap.Admin
                                            - cap.PriorityProcessor
                                            - cap.IntegrationUser
                                            - cap.WorkflowUser
                                            - cap.Report
```

## Legacy Components

| Component | Status | Notes |
|-----------|--------|-------|
| TRED Assessment System | Being migrated | Data now in Assessment Eligibility CAP app (HtrE0067* tables) |
| Legacy Job Bid System | Replaced | BidConnect is the replacement |
| OpenText (on-premise) | Active | Accessed via cloud-hosted xECM instance |

