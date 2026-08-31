# BidConnect Snapshot Implementation Guide

## Purpose

When a Posting is **closed** (either manually or by the batch scheduler after its close date/time passes), the system takes immutable snapshots. After that point, all UI screens and service endpoints that display data for that posting **must read from the snapshot** rather than the live tables.

**Two distinct snapshot types:**
1. **Employee Snapshot** — one per bidder per run. Captures the bidder's own employment state (their current position, seniority, union, department, etc.).
2. **Position Snapshot** — one per posting close. Captures the vacant position being posted (the position all bidders are bidding on).

### Shortcoming in Current Design — Position Snapshot

The current implementation stores position fields (`positionTitle`, `positionJobCode`, `positionUnionCode`, `positionHeadquarterCode`, `positionLocationCode`, `positionFullTimePartTime`, `positionWorkSchedule`) inside the **`EmployeeSnapshots`** entity. This is architecturally wrong because these fields describe the **vacant position being bid on** — which is the same for all bidders on that posting. A posting with 4 bidders duplicates the same position data 4 times, once in each bidder's snapshot row. Worse, it conflates two different concerns: the bidder's own state vs. the position they are bidding on. There is **no dedicated Position Snapshot** entity today, meaning there is no single source of truth for "what did the vacant position look like when bidding closed."

---

This guide documents:
1. What already exists (snapshot creation, schema, services).
2. The new `PostingPositionSnapshot` design.
3. The rule: "snapshot-enabled" means use frozen data, not live data.
4. How to implement snapshot-first reads in each service layer and UI.

---

## 0. Finalized Design Decisions

These decisions are settled and drive the implementation below.

1. **Transactional guarantee (Option 2 — atomic per-run, resilient per-bid).**
   The Position snapshot and the priority Run are created together, before the
   per-bid loop, so a Run never exists without its Position snapshot. Each
   bidder's Employee snapshot + evaluation is processed per bid; a failed
   bidder is recorded (`errorBids`) and can be reprocessed without corrupting
   other bidders or the posting-level frozen state. We do NOT roll back an
   entire posting because one bidder record is malformed.

2. **Position ↔ Requisition is 1:1.** A Posting resolves to a single vacant
   Position via its primary Requisition. No multi-position branching. The
   snapshot resolves the vacant position exactly the same way the live path
   does (primary requisition → its one position).

3. **Reports use snapshots.** For closed postings, the Report layer
   (Awards / Bypass / Withdrawn / URA) reads frozen position and bidder data
   through the same resolver, with full fallback to live data.

4. **Two genuinely different positions (not duplication).**
   - `PostingPositionSnapshots` = the **vacant position being bid on** (1 per
     posting close, shared by all bidders).
   - `EmployeeSnapshots.currentPosition*` = the **position the bidder currently
     holds** (their own state).
   - `EmployeeSnapshots.position*` (positionTitle/jobCode/union/HQ/…) = a copy
     of the **vacant** position that the **priority engine reads for rule
     evaluation**. These are RETAINED — not removed, not deprecated. The engine
     continues to use them. `PostingPositionSnapshots` is for display/audit.

5. **Permanent audit retention.** Snapshots are never purged or archived. Add
   indexes for query performance and avoid selecting `snapshotJson` in list
   queries, but there is no deletion/retention policy.

6. **Immutability (insert-only).** `EmployeeSnapshots` and
   `PostingPositionSnapshots` are insert-only. No service permits UPDATE or
   DELETE. Priority processing / DB persistence may CREATE; all consumer
   services are `@readonly`. A defensive `before(['UPDATE','DELETE'])` guard on
   the DB service rejects any mutation attempt (405). Force-reprocess APPENDS
   new-run snapshots; it never modifies or removes prior ones.

7. **Full fallback (non-breaking).** Every snapshot read goes through the
   resolver, which never hard-depends on a snapshot existing:
   - Posting Active → live data.
   - Posting Closed + snapshot exists → snapshot.
   - Posting Closed + snapshot missing (legacy run / pending / capture failed)
     → fall back to live data, never error.
   The resolver returns a `source` marker (`SNAPSHOT` / `LIVE` /
   `LIVE_FALLBACK`) so UIs/reports can optionally show "as of close" vs
   "current data (snapshot pending)".

---

## 1. Architecture Overview

```
┌──────────────────────────────────────────────────────────────────────────┐
│  Posting Status = Active  →  Live data everywhere                        │
└──────────────────────────────────────────────────────────────────────────┘
                                     │
            Posting close date/time passes (or manual close)
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  processExpiredPostingPriorities / processPostingPriorities               │
│                                                                          │
│  1. Sets Posting.status = 'Closed'                                        │
│                                                                          │
│  2. POSITION SNAPSHOT (once per posting):                                 │
│     → Reads the vacant Position linked to this Posting                    │
│     → Creates ONE PostingPositionSnapshot row                             │
│                                                                          │
│  3. EMPLOYEE SNAPSHOTS (once per bidder):                                 │
│     → For each qualifying Bid:                                            │
│        a. Reads live Employee data (the bidder's own state)               │
│        b. Creates EmployeeSnapshots row (bidder's current position,       │
│           seniority, union, department, etc.)                             │
│        c. Evaluates priority rules                                        │
│        d. Creates BidPriorityEvaluations row                              │
└──────────────────────────────────────────────────────────────────────────┘
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  Posting Status = Closed  →  ALL reads use snapshot data                 │
│                                                                          │
│  Position/Posting details  → from PostingPositionSnapshot (shared)       │
│  Bidder/Employee details   → from EmployeeSnapshots (per bidder)         │
└──────────────────────────────────────────────────────────────────────────┘
```

### Key Distinction

```
Position (vacant role)          Employee (bidder)
━━━━━━━━━━━━━━━━━━━━           ━━━━━━━━━━━━━━━━━━
One per Posting                 One per Bid
Shared by all 4 bidders         Unique to each bidder

PostingPositionSnapshot (1)     EmployeeSnapshots (4)
  └─ positionTitle                └─ Bidder A's current dept, seniority...
  └─ jobCode, union, HQ           └─ Bidder B's current dept, seniority...
  └─ workSchedule, pay            └─ Bidder C's current dept, seniority...
  └─ qualifications, etc.         └─ Bidder D's current dept, seniority...
```

---

## 2. What Already Exists

### 2.1 Employee Snapshots (per bidder) — EXISTS

**Location:** `db/schema.cds` (entity `EmployeeSnapshots`)

Captures the **bidder's own employment state** at close time. One row per bid per priority run.

| Category | Example Fields |
|----------|---------------|
| Identity | `employeeId`, `lanId`, `legalFirstName`, `legalLastName` |
| Contact | `workEmail`, `personalEmail` |
| Employment | `employeeStatus`, `employmentType`, `employeeClass`, `company`, `businessUnit`, `division`, `department`, `costCenter` |
| Bidder's Current Position | `currentPositionId`, `currentJobCode` |
| Pay | `payScaleArea`, `payScaleType`, `payScaleGroup`, `payScaleLevel` |
| Seniority | `hireDate`, `originalHireDate`, `adjustedServiceDate`, `previousBidAwardDate` |
| Union/Bid | `unionCode`, `bidUnitCode`, `aRights`, `careerStage`, `topOfRateIndicator`, `topOfRateDate`, `tieBreakCode` |
| Restrictions | `probationStatus`, `disciplinaryRestrictionFlag`, `disciplinaryRestrictionDate`, `recallLayoffStatus` |
| Full JSON | `snapshotJson` — complete serialized Employee object |

**Key constraints:**
- `@assert.unique.runBidSnapshot : [run, bid]` — one snapshot per bid per priority run.
- Linked to `BidPriorityRuns` via composition.

**Note:** The existing `position*` fields on `EmployeeSnapshots` (`positionTitle`, `positionJobCode`, `positionUnionCode`, etc.) were placed there for rule-evaluation convenience. They actually represent the **vacant position**, not the bidder's position. This is architecturally incorrect — that data belongs at the Posting level. See Section 2.5 for the cleanup plan.

### 2.2 Position Snapshot (per posting) — NEW (to be created)

See **Section 3** for the full design of `PostingPositionSnapshots`.

### 2.3 Snapshot Creation Logic

**Location:** `srv/PriorityProcessingService.js` → `buildSnapshotPayload()`

The employee snapshot is **persisted before any rule evaluation or bid update**.

```javascript
// Snapshot is intentionally persisted before any rule is evaluated or Bid is updated.
await db.create(db.entities.EmployeeSnapshots).entries(snapshotPayload);
```

### 2.4 Service Exposure (current state)

| Service | Entity | Access |
|---------|--------|--------|
| `PriorityProcessingService` | `Snapshots` (EmployeeSnapshots) | `@readonly` |
| `AdminService` | `EmployeeSnapshots` | `@readonly` |
| `BidConnectDataService` | `EmployeeSnapshots` | read/write |
| `CjbtService` | *not exposed* | **GAP** |
| `LeaderService` | *not exposed* | **GAP** |
| All services | `PostingPositionSnapshots` | **DOES NOT EXIST YET** |

### 2.5 "Posting Closed" Detection

**Location:** `srv/PriorityProcessingService.js`

```javascript
const isPostingClosedOrExpired = (posting, timestamp = new Date()) => {
  if (posting.status === 'Closed') return true;
  const closeValue = posting.postingCloseDateTime
    || (posting.endDate ? `${posting.endDate}T23:59:59Z` : '');
  if (!closeValue) return false;
  const closeTime = new Date(closeValue);
  return !Number.isNaN(closeTime.getTime()) && closeTime <= timestamp;
};
```

---

## 3. NEW: `PostingPositionSnapshots` Entity Design

### 3.1 Entity Definition (for `db/schema.cds`)

```cds
/**
 * Immutable snapshot of the vacant Position at the moment a Posting closes.
 * One row per Posting close event. All bidders for this Posting reference
 * this single frozen record for position details.
 */
@assert.unique.postingRun : [posting, run]
entity PostingPositionSnapshots : cuid, managed {
  // Links
  posting                  : Association to Postings not null;
  run                      : Association to BidPriorityRuns;
  position                 : Association to Positions;

  // Context
  postingId                : String(30);
  positionId               : String(40);
  snapshotAt               : Timestamp;
  snapshotSchemaVersion    : String(20);

  // ─── Full Position State (frozen) ───────────────────────────────────────
  positionTitle            : String(160);
  postingDescription       : String(200);
  desiredQualifications    : String(200);
  positionStatus           : String(40);
  effectiveStartDate       : Date;
  targetFillDate           : Date;
  jobCode                  : String(40);
  jobCodeDescription       : String(160);
  jobLevel                 : String(40);
  jobFamily                : String(120);
  jobSubFamily             : String(120);

  // Pay
  payScaleArea             : String(20);
  payScaleType             : String(20);
  payScaleGroup            : String(40);
  payScaleLevel            : String(40);
  hourlyRateMin            : Decimal(10,2);
  hourlyRateMax            : Decimal(10,2);

  // Organization
  company                  : String(80);
  businessUnit             : String(80);
  division                 : String(80);
  department               : String(120);
  costCenter               : String(40);
  region                   : String(80);

  // Location
  locationCode             : String(120);
  locationDescription      : String(255);
  headquarterCode          : String(80);
  headquarterDescription   : String(255);
  promoDemoArea            : String(80);

  // Union / Schedule
  unionCode                : String(40);
  unionDescription         : String(255);
  workSchedule             : String(120);
  regularTemporary         : String(40);
  fullTimePartTime         : String(40);
  employmentType           : String(40);
  employeeClass            : String(40);

  // Qualification flags
  gasPoolDrugTest          : Boolean;
  frClothing               : Boolean;
  fieldFacing              : Boolean;
  transmissionLine         : Boolean;
  classALicense            : Boolean;
  nerc                     : Boolean;
  faa                      : Boolean;
  careerStage              : String(80);

  // People
  managerEmployeeId        : String(20);
  managerName              : String(160);
  incumbentEmployeeId      : String(20);
  incumbentName            : String(160);

  // Posting-specific context (frozen)
  postingBeginDate         : Date;
  postingEndDate           : Date;
  postingOpenDateTime      : Timestamp;
  postingCloseDateTime     : Timestamp;
  postingJobCode           : String(40);
  postingLaborAgreementDept: String(80);
  postingQualificationsSummary : String(200);
  priorityScenario         : String(20);

  // Full JSON backup
  snapshotJson             : LargeString;
}
```

### 3.2 Relationship Model

```
Posting (closed)
  │
  ├── PostingPositionSnapshots (1) ← frozen vacant position + posting context
  │       Shared by all bidders
  │
  ├── BidPriorityRuns (1)
  │     │
  │     ├── EmployeeSnapshots (N) ← one per bidder, captures THEIR state
  │     │     └── bidder's own position, dept, seniority, union...
  │     │
  │     └── BidPriorityEvaluations (N) ← priority result per bidder
  │
  └── BidSubmissions (N) ← the bids themselves
```

### 3.3 What Goes Where

| Data | Snapshot Entity | Why |
|------|----------------|-----|
| Vacant position title, job code, HQ, union | `PostingPositionSnapshots` | Same for all bidders; belongs to the posting |
| Vacant position qualifications, pay scale | `PostingPositionSnapshots` | Position attributes, not bidder attributes |
| Posting dates, description, scenario | `PostingPositionSnapshots` | Posting-level context, shared |
| Bidder's name, email, LAN ID | `EmployeeSnapshots` | Unique per bidder |
| Bidder's current position/dept/cost center | `EmployeeSnapshots` | The bidder's own employment state |
| Bidder's seniority, hire date, union | `EmployeeSnapshots` | Used for priority rules per bidder |
| Bidder's eligibility flags | `EmployeeSnapshots` | Unique per bidder |

### 3.4 Snapshot Creation Logic (new)

Add to `processOnePosting()` in `srv/PriorityProcessingService.js`, **before** the per-bid loop:

```javascript
// ─── Position Snapshot (once per posting) ─────────────────────────────
if (!simulationMode) {
  const positionSnapshot = buildPositionSnapshotPayload({
    posting,
    position,    // the vacant position resolved from the primary requisition
    run: { ID: runKey, runId },
    timestamp: requestedAt
  });
  await db.create(db.entities.PostingPositionSnapshots).entries(positionSnapshot);
}
```

**New function: `buildPositionSnapshotPayload()`**

```javascript
const buildPositionSnapshotPayload = ({ posting, position, run, timestamp }) => {
  // Resolve descriptions for associated entities (headquarter, location, union, manager, incumbent)
  // These should be pre-loaded before calling this function.
  return {
    ID: cds.utils.uuid(),
    posting_ID: posting.ID,
    run_ID: run.ID,
    position_positionId: position ? position.positionId : null,
    postingId: posting.postingId || '',
    positionId: position ? position.positionId : '',
    snapshotAt: timestamp,
    snapshotSchemaVersion: 'POS-001',

    // Position fields
    positionTitle: position ? position.positionTitle : '',
    postingDescription: position ? position.postingDescription : '',
    desiredQualifications: position ? position.desiredQualifications : '',
    positionStatus: position ? position.status : '',
    effectiveStartDate: position ? position.effectiveStartDate : null,
    targetFillDate: position ? position.targetFillDate : null,
    jobCode: position ? position.jobCode_code : '',
    jobCodeDescription: '', // resolve from JobCodes lookup
    jobLevel: position ? position.jobLevel_code : '',
    jobFamily: position ? position.jobFamily : '',
    jobSubFamily: position ? position.jobSubFamily : '',
    payScaleArea: position ? position.payScaleArea : '',
    payScaleType: position ? position.payScaleType : '',
    payScaleGroup: position ? position.payScaleGroup : '',
    payScaleLevel: position ? position.payScaleLevel : '',
    hourlyRateMin: position ? position.hourlyRateMin : null,
    hourlyRateMax: position ? position.hourlyRateMax : null,
    company: position ? position.company : '',
    businessUnit: position ? position.businessUnit : '',
    division: position ? position.division : '',
    department: position ? position.department : '',
    costCenter: position ? position.costCenter : '',
    region: position ? position.region : '',
    locationCode: position ? position.location_code : '',
    locationDescription: '', // resolve from Locations lookup
    headquarterCode: position ? position.headquarter_code : '',
    headquarterDescription: '', // resolve from Locations lookup
    promoDemoArea: position ? position.promoDemoArea : '',
    unionCode: position ? position.union_code : '',
    unionDescription: '', // resolve from Unions lookup
    workSchedule: position ? position.workSchedule : '',
    regularTemporary: position ? position.regularTemporary : '',
    fullTimePartTime: position ? position.fullTimePartTime : '',
    employmentType: position ? position.employmentType : '',
    employeeClass: position ? position.employeeClass : '',
    gasPoolDrugTest: position ? Boolean(position.gasPoolDrugTest) : false,
    frClothing: position ? Boolean(position.frClothing) : false,
    fieldFacing: position ? Boolean(position.fieldFacing) : false,
    transmissionLine: position ? Boolean(position.transmissionLine) : false,
    classALicense: position ? Boolean(position.classALicense) : false,
    nerc: position ? Boolean(position.nerc) : false,
    faa: position ? Boolean(position.faa) : false,
    careerStage: position ? position.careerStage : '',
    managerEmployeeId: position ? position.manager_employeeId : '',
    managerName: '', // resolve from Employees lookup
    incumbentEmployeeId: position ? position.incumbent_employeeId : '',
    incumbentName: '', // resolve from Employees lookup

    // Posting context
    postingBeginDate: posting.beginDate || null,
    postingEndDate: posting.endDate || null,
    postingOpenDateTime: posting.postingOpenDateTime || null,
    postingCloseDateTime: posting.postingCloseDateTime || null,
    postingJobCode: posting.jobCode_code || '',
    postingLaborAgreementDept: posting.laborAgreementDept || '',
    postingQualificationsSummary: posting.qualificationsSummary || '',
    priorityScenario: posting.priorityScenario || '',

    // Full JSON for audit
    snapshotJson: JSON.stringify({
      schemaVersion: 'POS-001',
      capturedAt: timestamp,
      posting,
      position: position || null
    })
  };
};
```

### 3.5 EmployeeSnapshots Position Fields — RETAINED (engine inputs)

The following fields on `EmployeeSnapshots` describe the **vacant position** and
are also present, in richer form, on `PostingPositionSnapshots`:

- `positionId`, `positionTitle`, `positionJobCode`, `positionUnionCode`
- `positionHeadquarterCode`, `positionLocationCode`, `positionFullTimePartTime`, `positionWorkSchedule`
- `postingId`, `postingStatus`, `postingCloseDateTime`, `postingJobCode`, `postingLaborAgreementDept`
- `postingPriorityScenario`

**Decision: RETAIN — do NOT remove or deprecate these.** The priority engine
(`srv/lib/BidPriorityEngine.js`) reads these per-run snapshot fields
(`positionUnionCode`, `positionHeadquarterCode`, etc.) as **inputs to rule
evaluation**. They are not merely display fields. Removing them would change how
priorities are computed.

Division of responsibility:
- `EmployeeSnapshots.position*` → **priority engine evaluation** (per run, per bid).
- `PostingPositionSnapshots`   → **display / audit / reporting** (one per posting close).

Both are built from the **same source read** of the vacant Position during the
same posting-close transaction, so they cannot disagree.

---

## 4. The Core Rule

> **When `Posting.status === 'Closed'`:**
> - **Vacant position data** → read from `PostingPositionSnapshots` (one per posting)
> - **Bidder employee data** → read from `EmployeeSnapshots` (one per bidder)
> - **Never** read from live `Positions` or `Employees` tables for display

### Why?
- After close, the position may be edited (title changed, reclassified, pay adjusted).
- Employees may transfer, get promoted, change departments.
- The priority assignment was made based on the frozen state.
- Union contract compliance requires showing the state at time of evaluation.

### When snapshot is NOT available:
- If the posting is closed but priority processing hasn't run yet (edge case), fall back to live data with a visual indicator ("Snapshot pending").
- If the posting is still Active, always use live data.

---

## 5. Implementation Plan

### 5.1 Shared Utility: `resolveSnapshotData()`

Create a reusable helper that decides which data source to use for both position and employee.

**File:** `srv/lib/shared/snapshot-resolver.js`

```javascript
'use strict';

/**
 * Resolves position data for a given posting.
 * If the posting is Closed and a position snapshot exists, returns snapshot fields.
 * Otherwise returns live Position data.
 *
 * @param {object} db - CDS database connection
 * @param {object} posting - Posting row (must include ID, status)
 * @returns {object} { source: 'SNAPSHOT'|'LIVE', position: {...}, snapshot?: {...} }
 */
async function resolvePositionData(db, posting) {
  const { PostingPositionSnapshots, Positions, Requisitions, PostingRequisitions } = db.entities;

  if (posting && posting.status === 'Closed' && PostingPositionSnapshots) {
    const snapshotRows = await db.read(PostingPositionSnapshots)
      .where({ posting_ID: posting.ID })
      .orderBy('snapshotAt desc')
      .limit(1);

    const snapshot = snapshotRows[0];
    if (snapshot) {
      return {
        source: 'SNAPSHOT',
        position: mapPositionSnapshot(snapshot),
        postingContext: mapPostingContext(snapshot),
        snapshot
      };
    }
  }

  // Fallback to live data — resolve position via requisition chain
  let positionId = null;
  if (PostingRequisitions) {
    const link = await db.read(PostingRequisitions)
      .where({ posting_ID: posting.ID, isPrimary: true, isDeleted: false })
      .limit(1);
    if (link[0] && link[0].requisition_ID) {
      const req = await db.read(Requisitions)
        .where({ ID: link[0].requisition_ID, isDeleted: false })
        .limit(1);
      positionId = req[0] && req[0].primaryPosition_positionId;
    }
  }

  const position = positionId
    ? (await db.read(Positions).where({ positionId, isDeleted: false }).limit(1))[0]
    : null;

  return {
    source: 'LIVE',
    position: position || {},
    postingContext: posting,
    snapshot: null
  };
}

/**
 * Resolves employee data for a given bid.
 * If the posting is Closed and an employee snapshot exists, returns snapshot fields.
 * Otherwise returns live Employee data.
 */
async function resolveEmployeeData(db, bid, posting) {
  const { EmployeeSnapshots, Employees } = db.entities;

  if (posting && posting.status === 'Closed' && EmployeeSnapshots) {
    const snapshotRows = await db.read(EmployeeSnapshots)
      .where({ bid_ID: bid.ID, posting_ID: posting.ID })
      .orderBy('snapshotAt desc')
      .limit(1);

    const snapshot = snapshotRows[0];
    if (snapshot) {
      return {
        source: 'SNAPSHOT',
        employee: mapSnapshotToEmployee(snapshot),
        snapshot
      };
    }
  }

  // Fallback to live data
  const employeeRows = await db.read(Employees)
    .where({ employeeId: bid.employee_employeeId, isDeleted: false })
    .limit(1);

  return {
    source: 'LIVE',
    employee: employeeRows[0] || {},
    snapshot: null
  };
}

/**
 * Maps PostingPositionSnapshot to a Position-like object for UI consumption.
 */
function mapPositionSnapshot(snapshot) {
  return {
    positionId: snapshot.positionId,
    positionTitle: snapshot.positionTitle,
    postingDescription: snapshot.postingDescription,
    desiredQualifications: snapshot.desiredQualifications,
    status: snapshot.positionStatus,
    effectiveStartDate: snapshot.effectiveStartDate,
    targetFillDate: snapshot.targetFillDate,
    jobCode_code: snapshot.jobCode,
    jobCodeDescription: snapshot.jobCodeDescription,
    jobFamily: snapshot.jobFamily,
    jobSubFamily: snapshot.jobSubFamily,
    payScaleArea: snapshot.payScaleArea,
    payScaleType: snapshot.payScaleType,
    payScaleGroup: snapshot.payScaleGroup,
    payScaleLevel: snapshot.payScaleLevel,
    hourlyRateMin: snapshot.hourlyRateMin,
    hourlyRateMax: snapshot.hourlyRateMax,
    company: snapshot.company,
    businessUnit: snapshot.businessUnit,
    division: snapshot.division,
    department: snapshot.department,
    costCenter: snapshot.costCenter,
    location_code: snapshot.locationCode,
    locationDescription: snapshot.locationDescription,
    headquarter_code: snapshot.headquarterCode,
    headquarterDescription: snapshot.headquarterDescription,
    promoDemoArea: snapshot.promoDemoArea,
    union_code: snapshot.unionCode,
    unionDescription: snapshot.unionDescription,
    workSchedule: snapshot.workSchedule,
    regularTemporary: snapshot.regularTemporary,
    fullTimePartTime: snapshot.fullTimePartTime,
    gasPoolDrugTest: snapshot.gasPoolDrugTest,
    frClothing: snapshot.frClothing,
    fieldFacing: snapshot.fieldFacing,
    transmissionLine: snapshot.transmissionLine,
    classALicense: snapshot.classALicense,
    nerc: snapshot.nerc,
    careerStage: snapshot.careerStage,
    manager_employeeId: snapshot.managerEmployeeId,
    managerName: snapshot.managerName,
    incumbent_employeeId: snapshot.incumbentEmployeeId,
    incumbentName: snapshot.incumbentName,
    _snapshotAt: snapshot.snapshotAt,
    _snapshotSource: 'PostingPositionSnapshots'
  };
}

/**
 * Maps posting-level context from position snapshot.
 */
function mapPostingContext(snapshot) {
  return {
    postingId: snapshot.postingId,
    beginDate: snapshot.postingBeginDate,
    endDate: snapshot.postingEndDate,
    postingOpenDateTime: snapshot.postingOpenDateTime,
    postingCloseDateTime: snapshot.postingCloseDateTime,
    jobCode_code: snapshot.postingJobCode,
    laborAgreementDept: snapshot.postingLaborAgreementDept,
    qualificationsSummary: snapshot.postingQualificationsSummary,
    priorityScenario: snapshot.priorityScenario
  };
}

/**
 * Maps EmployeeSnapshot to an Employee-like object for UI consumption.
 */
function mapSnapshotToEmployee(snapshot) {
  return {
    employeeId: snapshot.employeeId,
    lanId: snapshot.lanId,
    legalFirstName: snapshot.legalFirstName,
    legalLastName: snapshot.legalLastName,
    workEmail: snapshot.workEmail,
    personalEmail: snapshot.personalEmail,
    employeeStatus: snapshot.employeeStatus,
    employmentType: snapshot.employmentType,
    employeeClass: snapshot.employeeClass,
    company: snapshot.company,
    businessUnit: snapshot.businessUnit,
    division: snapshot.division,
    department: snapshot.department,
    costCenter: snapshot.costCenter,
    supervisor_employeeId: snapshot.supervisorEmployeeId,
    location_code: snapshot.locationCode,
    headquarter_code: snapshot.headquarterCode,
    currentPosition_positionId: snapshot.currentPositionId,
    currentJobCode_code: snapshot.currentJobCode,
    laborAgreementDept: snapshot.laborAgreementDept,
    personnelArea: snapshot.personnelArea,
    personnelSubArea: snapshot.personnelSubArea,
    payScaleArea: snapshot.payScaleArea,
    payScaleType: snapshot.payScaleType,
    payScaleGroup: snapshot.payScaleGroup,
    payScaleLevel: snapshot.payScaleLevel,
    currentShift: snapshot.currentShift,
    currentWorkSchedule: snapshot.currentWorkSchedule,
    standardWeeklyHours: snapshot.standardWeeklyHours,
    hireDate: snapshot.hireDate,
    originalHireDate: snapshot.originalHireDate,
    adjustedServiceDate: snapshot.adjustedServiceDate,
    careerStage: snapshot.careerStage,
    probationStatus: snapshot.probationStatus,
    disciplinaryRestrictionFlag: snapshot.disciplinaryRestrictionFlag,
    disciplinaryRestrictionDate: snapshot.disciplinaryRestrictionDate,
    recallLayoffStatus: snapshot.recallLayoffStatus,
    rehireEligibility: snapshot.rehireEligibility,
    requiredCertificationFlags: snapshot.requiredCertificationFlags,
    licenseExpirationDates: snapshot.licenseExpirationDates,
    medicalFitnessClearanceFlag: snapshot.medicalFitnessClearanceFlag,
    previousBidAwardDate: snapshot.previousBidAwardDate,
    topOfRateIndicator: snapshot.topOfRateIndicator,
    topOfRateDate: snapshot.topOfRateDate,
    tieBreakCode: snapshot.tieBreakCode,
    union_code: snapshot.unionCode,
    bidUnit_code: snapshot.bidUnitCode,
    aRights: snapshot.aRights,
    _snapshotAt: snapshot.snapshotAt,
    _snapshotSource: 'EmployeeSnapshots'
  };
}

module.exports = { resolvePositionData, resolveEmployeeData, mapPositionSnapshot, mapSnapshotToEmployee };
```

---

### 5.2 Update `getBidExtraInfo` (CjbtService)

**File:** `srv/lib/handlers/bid-extra-info.js`

This is the primary handler that populates the Bidder Details screen. Currently it reads live `Employees` table unconditionally.

**Change:**

```javascript
// BEFORE (current):
const employeeRows = await safeRead('Employee', () =>
  db.read(Employees).where({ employeeId, isDeleted: false }).limit(1)
);
const employee = employeeRows[0] || {};

// AFTER (snapshot-aware):
const { resolveEmployeeData } = require('../shared/snapshot-resolver');

const postingRows = await safeRead('Posting', () =>
  db.read(Postings).columns('ID', 'status', 'postingCloseDateTime')
    .where({ ID: bid.posting_ID }).limit(1)
);
const posting = postingRows[0] || {};

const resolved = await resolveEmployeeData(db, bid, posting);
const employee = resolved.employee;
const dataSource = resolved.source; // 'SNAPSHOT' or 'LIVE'
```

---

### 5.3 Update `LeaderReviewBids` (LeaderService)

**File:** `srv/LeaderService.js` — the `READ` handler for `LeaderReviewBids`

```javascript
const { resolveEmployeeData } = require('./lib/shared/snapshot-resolver');

// For each bid being shown to the leader:
const resolved = await resolveEmployeeData(db, bid, posting);
const emp = resolved.employee;
const bidderName = [emp.legalFirstName, emp.legalLastName].filter(Boolean).join(' ');
```

---

### 5.4 Expose New Entities to Services

**`srv/CjbtService.cds`** — add:
```cds
@readonly entity EmployeeSnapshots as projection on db.EmployeeSnapshots;
@readonly entity PostingPositionSnapshots as projection on db.PostingPositionSnapshots;
```

**`srv/AdminService.cds`** — add:
```cds
@readonly entity PostingPositionSnapshots as projection on db.PostingPositionSnapshots;
```

**`srv/LeaderService.cds`** — add:
```cds
@readonly entity PostingPositionSnapshots as projection on db.PostingPositionSnapshots;
```

---

### 5.5 Update Position-Related UI Reads

Anywhere the UI currently displays the vacant position for a closed posting (position title in headers, job details section, etc.), the service handler should call:

```javascript
const { resolvePositionData } = require('../shared/snapshot-resolver');

const positionResult = await resolvePositionData(db, posting);
const vacantPosition = positionResult.position;
// Use vacantPosition.positionTitle, vacantPosition.workSchedule, etc.
```

---

## 6. Decision Matrix: When to Use Snapshot vs Live Data

| Posting Status | Snapshot Exists? | Position Data Source | Employee Data Source |
|----------------|-----------------|---------------------|---------------------|
| Active | N/A | **LIVE** Positions table | **LIVE** Employees table |
| Closed | Both snapshots exist | **PostingPositionSnapshots** | **EmployeeSnapshots** |
| Closed | Only employee snapshots | **LIVE** (legacy runs) | **EmployeeSnapshots** |
| Closed | No snapshots (processing pending) | **LIVE** + warning | **LIVE** + warning |
| Cancelled | N/A | **LIVE** | **LIVE** |

---

## 7. Fields by Snapshot Type

### 7.1 PostingPositionSnapshots — Vacant Position (shared by all bidders)

| UI Section | Field | Snapshot Column |
|-----------|-------|-----------------|
| Position Header | Title | `positionTitle` |
| Position Header | Status | `positionStatus` |
| Position Header | Position ID | `positionId` |
| Job Info | Job Code | `jobCode` |
| Job Info | Job Code Description | `jobCodeDescription` |
| Job Info | Job Family / Subfamily | `jobFamily`, `jobSubFamily` |
| Job Info | Career Stage | `careerStage` |
| Pay | Pay Scale Area/Type/Group/Level | `payScaleArea`, `payScaleType`, `payScaleGroup`, `payScaleLevel` |
| Pay | Hourly Rate Range | `hourlyRateMin`, `hourlyRateMax` |
| Organization | Company, BU, Division, Dept | `company`, `businessUnit`, `division`, `department` |
| Location | Location | `locationCode`, `locationDescription` |
| Location | Headquarter | `headquarterCode`, `headquarterDescription` |
| Union | Union | `unionCode`, `unionDescription` |
| Schedule | Work Schedule | `workSchedule` |
| Schedule | Regular/Temporary | `regularTemporary` |
| Schedule | Full-Time/Part-Time | `fullTimePartTime` |
| Qualifications | Drug Test, FR Clothing, etc. | `gasPoolDrugTest`, `frClothing`, `fieldFacing`, `transmissionLine`, `classALicense`, `nerc` |
| People | Manager | `managerEmployeeId`, `managerName` |
| People | Incumbent | `incumbentEmployeeId`, `incumbentName` |
| Posting | Description | `postingDescription` (from Position) |
| Posting | Desired Qualifications | `desiredQualifications` |
| Posting | Close Date | `postingCloseDateTime` |
| Posting | Scenario | `priorityScenario` |

### 7.2 EmployeeSnapshots — Bidder State (unique per bidder)

| UI Section | Field | Snapshot Column |
|-----------|-------|-----------------|
| Bidder Identity | Name | `legalFirstName`, `legalLastName` |
| Bidder Identity | Employee ID | `employeeId` |
| Bidder Identity | LAN ID | `lanId` |
| Contact | Work Email | `workEmail` |
| Contact | Personal Email | `personalEmail` |
| Employment | Type | `employmentType` |
| Employment | Department | `department` |
| Employment | Division | `division` |
| Employment | Cost Center | `costCenter` |
| Employment | Status | `employeeStatus` |
| Bidder's Current Position | Position ID | `currentPositionId` |
| Bidder's Current Position | Job Code | `currentJobCode` |
| Bidder's Current Position | Work Schedule | `currentWorkSchedule` |
| Location | Headquarter | `headquarterCode` |
| Location | Location | `locationCode` |
| Union | Union Code | `unionCode` |
| Union | Bid Unit | `bidUnitCode` |
| Pay | Pay Scale Group/Level | `payScaleGroup`, `payScaleLevel` |
| Seniority | Hire Date | `hireDate` |
| Seniority | Adjusted Service Date | `adjustedServiceDate` |
| Seniority | Career Stage | `careerStage` |
| Seniority | Tie Break Code | `tieBreakCode` |
| Eligibility | Disciplinary Restriction | `disciplinaryRestrictionFlag` |
| Eligibility | Probation | `probationStatus` |
| Eligibility | Top of Rate | `topOfRateIndicator` |
| Eligibility | A-Rights | `aRights` |
| Eligibility | Medical Fitness | `medicalFitnessClearanceFlag` |
| Eligibility | Recall/Layoff Status | `recallLayoffStatus` |

---

## 8. Testing Checklist

| # | Scenario | Expected Behavior |
|---|----------|-------------------|
| 1 | Posting Active, view position details | Live Position data shown |
| 2 | Posting Active, view bidder details | Live Employee data shown |
| 3 | Close posting via `processPostingPriorities` | 1 PostingPositionSnapshot + N EmployeeSnapshots created |
| 4 | View position details after close | PostingPositionSnapshot data used |
| 5 | View bidder details after close | EmployeeSnapshot data used |
| 6 | Position title edited AFTER close | UI still shows old title from position snapshot |
| 7 | Employee transfers dept AFTER close | Bidder details still show OLD department from employee snapshot |
| 8 | Simulation mode (no DB writes) | No snapshots persisted; live data shown |
| 9 | Force reprocess (new run) | New snapshots created; latest snapshots used |
| 10 | Posting Cancelled (never processed) | Live data shown, no snapshot |
| 11 | 4 bidders on same posting | All 4 see same position snapshot; each has unique employee snapshot |
| 12 | Leader Review Bids for closed posting | Snapshot data used for bidder name/details |

---

## 9. Migration / Rollout Steps

1. **Phase 1 — Data model**
   - Add `PostingPositionSnapshots` entity to `db/schema.cds`.
   - Add composition link on `BidPriorityRuns` (optional) or standalone association to `Postings`.
   - Deploy schema.

2. **Phase 2 — Snapshot creation**
   - Add `buildPositionSnapshotPayload()` function.
   - Insert call in `processOnePosting()` before the per-bid loop.
   - Ensure description lookups (jobCode, location, HQ, union, manager, incumbent names) are resolved.

3. **Phase 3 — Backend resolver utility** (`snapshot-resolver.js`)
   - Create the shared resolver module with both `resolvePositionData` and `resolveEmployeeData`.
   - Unit test with mock data.

4. **Phase 4 — CjbtService integration**
   - Integrate `resolveEmployeeData` into `getBidExtraInfo`.
   - Expose `PostingPositionSnapshots` and `EmployeeSnapshots` in `CjbtService.cds`.
   - UI handlers use `resolvePositionData` for position-detail sections.

5. **Phase 5 — LeaderService integration**
   - Update `LeaderReviewBids` handler to use snapshot data.
   - Expose `PostingPositionSnapshots` in `LeaderService.cds`.

6. **Phase 6 — Position Summary app**
   - Extend the Fiori Elements annotations/service to include snapshot-aware data.

7. **Phase 7 — Deprecate redundant fields**
   - Mark position-related fields on `EmployeeSnapshots` as deprecated.
   - Continue populating for backward compatibility but stop reading them in new code.

---

## 10. Key Files Reference

| File | Role |
|------|------|
| `db/schema.cds` | `EmployeeSnapshots` entity + **NEW** `PostingPositionSnapshots` entity |
| `srv/PriorityProcessingService.js` | `buildSnapshotPayload()`, `processOnePosting()`, `isPostingClosedOrExpired()`, **NEW** `buildPositionSnapshotPayload()` |
| `srv/PriorityProcessingService.cds` | Exposes `Snapshots` entity + **NEW** `PostingPositionSnapshots` |
| `srv/AdminService.cds` | Exposes `EmployeeSnapshots` + **NEW** `PostingPositionSnapshots` as readonly |
| `srv/CjbtService.cds` | **Needs**: expose `EmployeeSnapshots` + `PostingPositionSnapshots` |
| `srv/LeaderService.cds` | **Needs**: expose `PostingPositionSnapshots` |
| `srv/lib/handlers/bid-extra-info.js` | **Needs**: snapshot-first read logic for employee data |
| `srv/LeaderService.js` | **Needs**: snapshot-first for `LeaderReviewBids` |
| `srv/lib/shared/snapshot-resolver.js` | **New**: shared resolver utility for both position and employee snapshots |

---

## 11. Important Considerations

### 11.1 What is NOT Snapshotted (always read live)

| Data | Reason |
|------|--------|
| Bid action history (`BidActions`) | Actions continue after close (award, withdrawal, etc.) |
| Award offers (`AwardOffers`) | Created after priority processing |
| Assessments | External system data, always current |
| Active PD records | Always current state |
| Resume attachments | Always live |
| Bid disposition changes | Evolve through the award process |

### 11.2 Multiple Runs / Force Reprocess

If `forceReprocess: true` is used, a new `BidPriorityRun` and new snapshots (both position and employee) are created. The resolver should use the **most recent snapshot** (`ORDER BY snapshotAt DESC LIMIT 1`) for display purposes.

### 11.3 Backward Compatibility

Existing `EmployeeSnapshots` rows still contain the position-related fields (`positionTitle`, `positionJobCode`, etc.) from before `PostingPositionSnapshots` existed. New code should:
- Read position data from `PostingPositionSnapshots` if available.
- Fall back to the `EmployeeSnapshots.position*` fields for legacy runs that pre-date the new entity.
- Continue writing those fields in `buildSnapshotPayload()` for backward compatibility.

### 11.4 Performance

- **PostingPositionSnapshots**: Small table (one row per posting close). No performance concern.
- **EmployeeSnapshots**: Can grow large. Ensure index on `(bid_ID, posting_ID, snapshotAt DESC)`.
- Avoid selecting `snapshotJson` LargeString columns in list queries.

### 11.5 One Posting, Multiple Positions (future)

If the system ever supports multiple positions per posting (multi-position postings), `PostingPositionSnapshots` would need one row per position per posting close. The current design already supports this via the `position` association — just create multiple rows. The query in `resolvePositionData` would then need a position filter.

---

## Summary

Two snapshot types serve two distinct purposes:

| Snapshot | Scope | Created | Used For |
|----------|-------|---------|----------|
| `PostingPositionSnapshots` | 1 per posting close | Once when posting closes | Displaying the vacant position as it was when bidding ended |
| `EmployeeSnapshots` | 1 per bidder per run | Once per qualifying bid | Displaying each bidder's state at evaluation time |

The shared resolver utility (`snapshot-resolver.js`) provides a single entry point that services call instead of reading live tables. The decision is simple: if posting is Closed and a snapshot exists, use it. Otherwise fall back to live.

---

## 12. Implementation Status & Remaining Work

This section tracks what has been implemented versus what is still outstanding.
It reflects the current state of the codebase.

### 12.1 Done

| Area | Change | Location |
|------|--------|----------|
| Data model | `PostingPositionSnapshots` entity added (immutable, `@assert.unique.postingRun : [posting, run]`, `run` mandatory) | `db/schema.cds` |
| Data model | `EmployeeSnapshots.position*` fields annotated as RETAINED priority-engine inputs (not deprecated) | `db/schema.cds` |
| Capture | `buildPositionSnapshotPayload()` + `resolveVacantPositionForSnapshot()` (batch-resolves jobCode / location / HQ / union / manager / incumbent descriptions; 1:1 vacant position via primary requisition) | `srv/PriorityProcessingService.js` |
| Capture | Position snapshot created **atomically with the Run**, right after `BidPriorityRuns` create, before the per-bid loop; non-simulation only (Option 2) | `srv/PriorityProcessingService.js` |
| Immutability | `before(['UPDATE','DELETE'])` → reject 405 on `EmployeeSnapshots` and `PostingPositionSnapshots` | `srv/BidConnectDataService.js` (DB module) |
| Resolver | `snapshot-resolver.js` with `resolvePositionData` / `resolveEmployeeData` + mappers; full fallback returning `source` = `SNAPSHOT` / `LIVE` / `LIVE_FALLBACK` | `srv/lib/shared/snapshot-resolver.js` |
| Exposure | `PostingPositionSnapshots` exposed on DB service (writable-for-create), and `@readonly` on PriorityProcessing, Admin, Cjbt, Leader, Report; `EmployeeSnapshots` added to Cjbt/Leader/Report | respective `*.cds` |
| Exposure | `PostingPositionSnapshots` added to the app-side remote model | `srv/external/BidConnectExternalService.cds` |
| Read path | `getBidExtraInfo` (Bidder Details) uses `resolveEmployeeData` — snapshot-first for the bidder/employee block; assessments, active PD, action history and award offer remain **live** | `srv/lib/handlers/bid-extra-info.js` |
| Read path | `onReadLeaderReviewBids` uses `resolveEmployeeData` for bidder name / current job / HQ on closed postings; resume / feedback / posting stay **live** | `srv/lib/handlers/leader-position.js` |
| Auth | Commented `@requires: ['PriorityProcessor', 'IntegrationUser']` on `PriorityProcessingService` (invoked by CPI as a scheduled Job + manual PriorityProcessor runs); kept commented for dev phase | `srv/PriorityProcessingService.cds` |

### 12.2 Remaining Work

1. **Position-detail UI reads (`resolvePositionData`) not yet wired.**
   The **employee** resolver is integrated in the two bidder-facing handlers.
   The **vacant-position** display sections (position title / job / HQ / pay in
   headers and job-detail facets for a closed posting) still read live and
   should be switched to `resolvePositionData(db, posting)`. Candidate handlers:
   - CJBT Requisition/Posting detail position facets.
   - Position Summary app position-detail sections.
   - Candidate/Leader posting detail where the vacant position is shown.

2. **Reports snapshot-first row building not yet implemented.**
   `EmployeeSnapshots` and `PostingPositionSnapshots` are now exposed on
   `ReportService`, but `ReportService.js` still builds rows from the pre-joined
   DB report views (live-derived). To honor "reports use snapshots" (Decision 3),
   the report handlers must resolve bidder + vacant-position fields via the
   resolver for closed postings. This is a separate, larger effort because the
   reports currently read aggregate views rather than per-posting rows.

3. **Performance index (HANA).**
   Add an index on `EmployeeSnapshots (bid_ID, posting_ID, snapshotAt DESC)` and,
   optionally, on `PostingPositionSnapshots (posting_ID, snapshotAt DESC)` to
   keep the resolver's "latest snapshot" lookups fast. Avoid selecting
   `snapshotJson` in list queries.

4. **Build / test verification pending.**
   Changes were verified by inspection only (Node/CDS CLI was not available in
   the working shell). Run `cds build` / `cds watch` to confirm the two modules
   compile (new entity + projections across DB and app), then exercise the
   Testing Checklist in Section 8.

5. **Optional: surface the `source` marker to UIs.**
   The resolver already returns `SNAPSHOT` / `LIVE` / `LIVE_FALLBACK`.
   `getBidExtraInfo` currently only logs it (to avoid changing the typed CDS
   return). If the UI should display an "as of close" vs "current data (snapshot
   pending)" indicator, add a field to the relevant return types and populate it.

### 12.3 Notes / Constraints Confirmed During Implementation

- **Two different positions** are intentional and not de-duplicated:
  `EmployeeSnapshots.currentPosition*` (bidder's held position) vs.
  `PostingPositionSnapshots` (vacant position bid on). See Decision 4.
- **`EmployeeSnapshots.position*` retained** — the priority engine reads them as
  evaluation inputs. Only display/audit reads use `PostingPositionSnapshots`.
- **Non-breaking rollout** — because every read falls back to live data, the
  entity + capture can ship and reads can be integrated incrementally without
  breaking existing closed postings (which show live data until reprocessed).
