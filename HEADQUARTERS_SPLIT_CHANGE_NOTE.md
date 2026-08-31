# Change Note: Split `Locations` into `Locations` + `Headquarters` (clean, separate table)

Status: IMPLEMENTED (pending build verification). The split has been applied
across both CAP projects per the plan below. Two decisions were settled and one
build step remains for the team to run locally.

## 0. Implementation status & decisions

### Two separate CAP projects (path correction)
The plan's `db/*` paths live in the **DB project**, not under the app project:
- **App/service project:** `htr_e0006_bidconnect_app/.../htr_e0006_bidconnect-app/`
  — `srv/*.cds|*.js`, `srv/external/BidConnectExternalService.cds`, `app/**`.
- **DB project:** `htr_e0006_bidconnect_db/.../htr_e0006_bidconnect_db/`
  — `db/schema.cds`, `db/report-views.cds`, `db/data/*.csv`,
  `srv/BidConnectDataService.cds`.
So Sections 4.1–4.4 apply to the DB project; Sections 4.5–4.9 to the app project.

### Settled decisions
- **`Employees.location` STAYS on `Locations`** (treated as a physical location).
- **Exposed projection name ALIGNED to `Headquarters`** (the singular
  `Headquarter` alias was dropped). All value-help `CollectionPath` and
  `annotate service.Headquarter` references were renamed to `Headquarters`.

### What was changed
- DB schema: added `Headquarters : managed`; removed `isLocation`/`isHeadquarter`
  from `Locations`; retargeted `Employees.headquarter`, `Positions.headquarter`,
  `AwardOffers.headquarter`, `HeadquarterBidRights.headquarter`, and
  `RequisitionFlexibleLocations.location` to `Headquarters`. Kept
  `Positions.location` and `Employees.location` on `Locations`.
- DB service: added `Headquarters` projection. `report-views.cds` unchanged
  (`Headquarters` exposes `description`).
- App external mirror: added `Headquarters`, dropped flags, retargeted the same
  associations.
- App services: `Headquarter` -> `Headquarters` on `db.Headquarters` in
  Leader/Cjbt/Candidate; dropped flags from `LeaderService.Locations`; added
  full-CRUD `Headquarters` to Admin; added `Headquarters` to Integration.
- Handlers: `bid-action.js` resolves award HQs against `Headquarters` and uses
  `position.headquarter_code` as the main code (no longer falls back to
  `location_code`); `leader-position.js` enrichment + additional-code validation
  moved to `Headquarters` (message now "Additional Headquarters");
  `bid-extra-info.js` employee-HQ lookup moved to `Headquarters`;
  `AdminService.js` SITES import dropped flags + a `HEADQUARTERS` import def added.
- UI: value-help `CollectionPath` renamed to `Headquarters`; both "Additional
  Headquarters" pickers repointed from `/Locations` (flag filter) to
  `/Headquarters`; admin app gained an editable `Headquarters` section and the
  Sites grid lost the flag checkboxes.

### Data / build state
- `db/data/htr.e0006.bidconnect-Headquarters.csv` already exists (1,489 rows) and
  `...-Locations.csv` already has the flag columns stripped. These now match the
  new schema.
- BUILD NOT RUN HERE: Node.js/npm are not installed on this machine and neither
  project has `node_modules`. Run `npm install` then `cds build --production` in
  BOTH projects to verify. Static checks confirmed all `Headquarters` references
  resolve and no stray singular `Headquarter` projection/collection remains.
- Orphaned scripts under `scripts_orphan/` still reference the old flags; they
  are dead code and were intentionally left untouched.

---

Original plan (for reference) follows. This note was ANALYSIS / PLAN ONLY when
written; the items above record what was actually implemented.

## 1. Goal

Today a single `Locations` entity (business key `code`) represents BOTH physical
locations and headquarters, discriminated by two booleans `isLocation` /
`isHeadquarter`. Entities reference it through two associations: `location` and
`headquarter`.

Target: a **clean split** where `Headquarters` is its **own separate table**
with its own keyspace. `Locations` keeps only physical sites. The
`isLocation` / `isHeadquarter` discriminator flags are removed. All
`headquarter` associations retarget from `Locations` to `Headquarters`.

### HEADLINE RULE
Everywhere a `headquarter` association currently points to `Locations`, it must
point to `Headquarters` instead. Only the association *target* changes; the
association name (`headquarter`) and its generated FK column (`headquarter_code`)
stay the same.

### CRITICAL SEMANTIC CORRECTION — "additional locations" ARE additional headquarters
`RequisitionFlexibleLocations` (labelled "Additional Locations" in code/UI) is
**semantically the set of ADDITIONAL HEADQUARTERS** for a requisition, not
physical sites. Its `location` association currently points to `Locations`, which
is wrong. It must be aligned to point to `Headquarters` (main HQ + additional
HQs, all resolving against the `Headquarters` table). This means:
- `RequisitionFlexibleLocations.location` -> retarget to `Headquarters`.
- The award-HQ picker (`bid-action.js loadAvailableAwardHeadquarters`) — already
  named for headquarters — must resolve main + additional codes against
  `Headquarters`, not `Locations`.
- Additional-code VALIDATION currently checks against `Locations`
  (`leader-position.js` line ~684/699-702; `requisition.js` validation) — must
  check against `Headquarters`.
- UI "Additional Locations" MultiComboBox, its value-help `CollectionPath`, and
  labels (`labelAdditionalLocations`, `maxAdditionalLocations`) should resolve
  the HQ collection and, ideally, be relabelled "Additional Headquarters".
- OPTIONAL (larger churn) — rename the entity `RequisitionFlexibleLocations` ->
  e.g. `RequisitionFlexibleHeadquarters`, the field `location` -> `headquarter`,
  and the `flexibleLocationsCsv` action param -> `flexibleHeadquartersCsv`. If we
  do NOT rename (to limit blast radius), keep the names but document that
  "location" here means "headquarter" and retarget the association only.

## 2. Key decisions (settled)

1. **Separate table, not a filtered view.** `Headquarters` is a real entity /
   HANA table, seeded from its own CSV. The current `where isHeadquarter = true`
   projections are replaced by direct projections on `db.Headquarters`.
2. **Keep association + FK column names.** Association stays named `headquarter`,
   so the generated FK column stays `headquarter_code`. This avoids touching the
   large body of JS handlers, UI `$expand/$select`, snapshot columns, and CSV
   headers that hard-code `headquarter_code` / `location_code`. Only the
   association *target* changes (`Locations` -> `Headquarters`).
3. **Drop the flags.** `isLocation` and `isHeadquarter` are removed from the
   `Locations` entity, its external mirror, seed CSV, admin UI, and value-help
   fragments.
4. **Headquarters keyspace.** `Headquarters` uses the same `code` business key
   type as `Locations` (`String(120)`) so existing `headquarter_code` values in
   Employees/Positions/AwardOffers/HeadquarterBidRights seed data remain valid
   once those codes exist as `Headquarters` rows.
5. **Almost everything is a headquarter; `Locations` is the small exception.**
   The only genuine physical-location usage is `Positions.location`
   (`position.location_code`), which is resolved for real site detail
   (city/state/address, `postingLocation`) in emails and CPI payloads. THAT stays
   on `Locations`. Every other former "location" reference is really a
   headquarter and moves to `Headquarters`:
   - `Positions.location` -> STAYS `Locations` (true physical site).
   - `RequisitionFlexibleLocations.location` -> `Headquarters` (additional HQs).
   - `Employees.location` -> only ever used as a bare code string (never resolved
     for address/city). Treat as headquarter and move to `Headquarters` UNLESS
     the team confirms it is a real site. FLAG for confirmation.
   - All `headquarter` associations -> `Headquarters`.

## 3. Data findings (basis for migration)

- `Locations` seed CSV: **1,489 rows, ALL `isLocation=true, isHeadquarter=false`.**
  Zero rows are flagged as headquarters. No `both`-flagged rows. No `code='*'`
  sentinel row.
- Conclusion: there is **no headquarters master data today**. Headquarters are
  referenced only via `headquarter_code` on Employees / Positions / AwardOffers /
  HeadquarterBidRights, resolved against the shared Locations codes.
- Employees CSV and Positions CSV both carry `location_code` AND
  `headquarter_code` columns.
- Usage boundary confirmed in code: physical-site detail (city/state/address) is
  read only from `Positions.location_code` (CjbtService.js ~105, candidate-email.js
  ~49, cpi-integration.js ~133). `Employees.location_code` is only emitted as a
  bare code. So `Locations` (physical sites) is needed almost exclusively for
  `Positions.location`; the bulk of "location" references are headquarters.
- Since HQ codes today are the SAME codes currently stored in `Locations`, the
  Headquarters seed likely = the distinct `headquarter_code` set (plus additional
  HQ codes the team has) promoted into `Headquarters`. Physical `Locations` may
  shrink to only the codes actually used by `Positions.location`.
- DONE (data): `db/data/htr.e0006.bidconnect-Headquarters.csv` has been created
  as a FULL COPY of the Locations rows (1,489 rows), with the two flag columns
  (`isLocation`, `isHeadquarter`) removed. Columns: code, name, description,
  startDate, endDate, status, division, workArea, address1, address2, city,
  state, postalCode, country. This guarantees every existing `headquarter_code`
  resolves once the `Headquarters` entity exists.
  NOTE: this CSV will NOT load until the `Headquarters` entity is added to
  `db/schema.cds`, and the entity's field names must match these columns.

## 4. Layer-by-layer change list

### 4.1 DB module — `db/schema.cds`
- ADD new entity `Headquarters : managed` with `key code : String(120)` plus the
  HQ-relevant fields (`name`, `description`, address fields as needed, `status`,
  `startDate`, `endDate`). Do NOT add the discriminator flags.
- REMOVE `isLocation` and `isHeadquarter` from `Locations`.
- RETARGET associations from `Locations` to `Headquarters` (keep the name
  `headquarter` so FK column stays `headquarter_code`):
  - `Employees.headquarter`
  - `Positions.headquarter`
  - `AwardOffers.headquarter`
  - `HeadquarterBidRights.headquarter` — NOTE: this field is part of unique key
    `@assert.unique.headquarterBidRight : [jobCode, laborAgreementDept, headquarter, personnelSubArea, beginDate]`. Retargeting the association is fine; the FK column
    name is unchanged so the constraint still resolves. Verify after build.
  - `RequisitionFlexibleLocations.location` — this represents ADDITIONAL
    HEADQUARTERS (see Critical Semantic Correction above). Retarget to
    `Headquarters`. If renaming, `location` -> `headquarter`
    (FK column `location_code` -> `headquarter_code`) and consider renaming the
    entity to `RequisitionFlexibleHeadquarters`.
  - `Employees.location` — used only as a bare code (never resolved for
    site detail). Treat as headquarter and retarget to `Headquarters`, PENDING
    team confirmation it is not a real site.
- LEAVE unchanged (the ONLY genuine physical-location association):
  - `Positions.location` -> STAYS `Association to Locations`. This is the small
    physical-site part (city/state/address used in emails/CPI). Everything else
    is headquarters.
- Snapshot string columns (`EmployeeSnapshots.headquarterCode/locationCode/positionHeadquarterCode`,
  `PostingPositionSnapshots.headquarterCode/headquarterDescription/...`) are plain
  copied strings — NO structural change. They keep storing codes/descriptions.

### 4.2 DB module — `srv/BidConnectDataService.cds`
- ADD `entity Headquarters as projection on db.Headquarters;` (with a commented
  `@restrict` block matching the lookup pattern already used for `Locations`).
- `Locations` projection stays.

### 4.3 DB module — `db/report-views.cds`
- All six report views derive `headquarters` via `...headquarter.description`
  (lines ~21, 44, 66, 89, 108, 123). Since the `headquarter` association now
  targets `Headquarters`, confirm `Headquarters` exposes a `description` (or
  switch to `.name`) so these path expressions still compile.
  Views affected: AwardsReportView, WithdrawnReportView, NoQualBidderReportView,
  BypassReportView, JobAwardReportView, UraReportView.

### 4.4 DB module — seed data (`db/data/`)
- CREATE `htr.e0006.bidconnect-Headquarters.csv` with the HQ master rows
  (see Section 3 ACTION REQUIRED).
- EDIT `htr.e0006.bidconnect-Locations.csv`: remove the trailing
  `isLocation,isHeadquarter` columns from the header and every row (1,489 rows).
- No change needed to `Employees` / `Positions` CSVs (they already use
  `headquarter_code`, which now resolves to the new table).

### 4.5 App module — `srv/external/BidConnectExternalService.cds`
- This hand-maintained mirror must stay in lock-step:
  - ADD `@cds.persistence.skip: true entity Headquarters { key code; name; description; ... }`.
  - REMOVE `isLocation` / `isHeadquarter` from the mirrored `Locations`.
  - RETARGET the mirrored associations `Employees.headquarter`, `Positions.headquarter`,
    `AwardOffers.headquarter`, `HeadquarterBidRights.headquarter` to `Headquarters`.

### 4.6 App module — service projections (`srv/*.cds`)
Replace the four flag-filtered HQ projections with plain projections on the new
entity, and drop flag selections from `Locations` projections:
- `LeaderService.cds`: `Headquarter ... where isHeadquarter = true` ->
  `entity Headquarters as projection on db.Headquarters;` and remove
  `isLocation/isHeadquarter` from the `Locations` projection column list.
- `CjbtService.cds`: same replacement for its `Headquarter` projection.
- `CandidateService.cds`: same replacement for its `Headquarter` projection.
- `AdminService.cds`: `Locations` projection — drop the flags; ADD a
  `Headquarters` projection for HQ maintenance.
- `IntegrationService.cds`: keep `Locations`; ADD `Headquarters` projection if
  integration must push HQ master (confirm with CPI owners).
- NOTE: the projected entity name in the UI-facing services is currently
  `Headquarter` (singular). Decide whether to keep that alias name (least UI
  churn) or rename to `Headquarters`. Recommendation: keep the exposed name
  `Headquarter` to avoid touching UI `CollectionPath` references (Section 4.8).

### 4.7 App module — handlers (`srv/*.js`, `srv/lib/**`)
Association + FK column names are unchanged, but because "additional locations"
are really additional headquarters, several handlers must switch their code
lookups/validation from `Locations` to `Headquarters`:
- `srv/lib/handlers/bid-action.js` — `loadAvailableAwardHeadquarters` builds
  main + additional codes and resolves descriptions from `Locations` (line ~552).
  CHANGE the description/validation lookup to `Headquarters`. Main code comes from
  `position.headquarter_code`/`location_code`; additional codes come from
  `RequisitionFlexibleLocations` (now additional HQs). Confirm the "main" code
  used is the HQ code, not the physical `location_code`.
- `srv/lib/handlers/leader-position.js` — mass-create validates additional codes
  against `Locations` (reads `Locations` at line ~684, validates line ~699-702
  with message "Invalid Additional Location code(s)"). CHANGE to read/validate
  against `Headquarters`; update the message to "Additional Headquarters".
- `srv/lib/handlers/requisition.js` — `replaceFlexibleLocations` +
  `parseLocationCodes` + `validateLocationCount` operate on the additional-HQ set.
  If any code validation reads `Locations`, switch to `Headquarters`. (The
  create/delete of `RequisitionFlexibleLocations` rows themselves is unaffected
  by table target beyond the association retarget.)
- `srv/PriorityProcessingService.js` — resolves `Locations` by code for snapshot
  descriptions (position headquarter/location). If HQ description must come from
  `Headquarters`, update the resolve; otherwise snapshots store whatever code is
  present (no structural break).
- `srv/AdminService.js` — SITES import config maps CSV to `Locations` with the
  boolean columns. REMOVE the `isLocation/isHeadquarter` mapping; ADD a
  Headquarters import definition if admin imports HQ.
- No change expected: `cpi-integration.js`, `candidate-email.js`,
  `snapshot-resolver.js`, `email-template-variation.js`, `ReportService.js`
  (they read `headquarter_code` / snapshot strings, names unchanged).

### 4.8 App module — UI / Fiori (`app/**`)
- Value-help ValueLists that use `CollectionPath : 'Headquarter'` keep working IF
  the exposed projection name stays `Headquarter` (recommended). Files:
  - `app/bidconnect-position-summary/annotations.cds` (headquarterCode ValueList,
    `annotate service.Headquarter`).
  - `app/bidconnect-union-bids/annotations.cds` (Positions.headquarter ValueList,
    `annotate service.Headquarter`).
- "Additional Locations" picker is really the ADDITIONAL HEADQUARTERS picker —
  REPOINT it from `/Locations` to the HQ collection and remove the flag filter:
  - `app/bidconnect-position-summary/webapp/ext/fragment/RequisitionDetails.fragment.xml`
    (~line 47) — MultiComboBox bound to `/Locations` filtered `isLocation eq true`.
    Change binding to the Headquarters collection (`/Headquarters` or the exposed
    `Headquarter`); drop the `isLocation` filter. Consider relabelling to
    "Additional Headquarters".
  - `app/bidconnect-requisition-search/webapp/ext/fragment/RequisitionDetails.fragment.xml`
    (~line 42) — same pattern, same change.
  - Related JS/labels: `CreateRequisitionActions.js`, `PositionActions.js`
    (`MAX_ADDITIONAL_LOCATIONS`, `flexibleLocationsCsv`, `labelAdditionalLocations`,
    `maxAdditionalLocations` i18n) — no functional break if names kept, but the
    picker source and labels should reflect headquarters.
- ADMIN UI — must change (see dedicated subsection 4.9 below).

### 4.9 App module — NEW editable Headquarters section in the Admin app
The admin app (`app/bidconnect-admin`) treats every master table as a "picklist"
section. A single `<Select id="picklistTableSelect" selectedKey="{ui>/picklistTableKey}"
change=".onPicklistTableChange">` (Main.view.xml ~line 397) lists sections as
`<core:Item key="..." text="..."/>`, and each entity has ONE
`<Table visible="{= ${ui>/picklistTableKey} === '<KEY>' }" items="{/<Entity>}">`.
Locations today is the `SITES` entry (`key="SITES" text="Locations & Headquarters"`,
line 398) bound to `{/Locations}`. Headquarters follows the SAME picklist pattern.
All tables use the default model (dataSource `adminService` -> `/odata/v4/admin/`);
NO new manifest data source is needed.

Prerequisite (service): `AdminService.cds` must expose `Headquarters` as a
FULL-CRUD projection (NOT `@readonly`) so admin users can create/edit/delete:
`entity Headquarters as projection on db.Headquarters;`

Steps:
1. `webapp/view/Main.view.xml`:
   - ADD a new `<Table id="headquartersTable" items="{/Headquarters}"
     visible="{= ${ui>/picklistTableKey} === 'HEADQUARTERS' }" ...>` modelled on
     `sitesTable`, with editable `Input`s for the fields to maintain
     (`code`, `name`, `description`, and any address/status fields exposed on the
     `Headquarters` entity). Reuse `change=".onConfigurationChanged"`.
   - Give it the same Add/Delete/Import/Export toolbar buttons, using the
     `core:CustomData key="area"` pattern (e.g. `value="headquarters"`).
2. `webapp/view/Main.view.xml` (Sites cleanup):
   - REMOVE the two flag `CheckBox`es (`selected="{isLocation}"` /
     `selected="{isHeadquarter}"`) and their two columns from `sitesTable`
     (~lines 428-429). Sites become a plain code/description table.
3. `webapp/controller/Main.controller.js`:
   - ADD `HEADQUARTERS` to the section switcher / sort-option config (~line 85).
   - The generic handlers (`onConfigurationChanged`, `onAddPicklistRow`,
     `onDeletePicklistRow`, `onImportAdminCsv`, `onExportAdminCsv`) can be reused;
     wire the new section's `area` and new-row payload (fields WITHOUT the flags).
   - REMOVE the Sites new-row flag payload (~line 2022
     `{isLocation:true, isHeadquarter:false}`) and any flag references in sort
     options.
4. Add a nav/menu entry so users can pick the new "Headquarters" section
   (wherever the section list / IconTabBar / SegmentedButton items are defined).
5. i18n: add a label for the new "Headquarters" section title.

Result: admin users get a dedicated editable Headquarters grid (create/edit/
delete + CSV import/export), exactly like the existing Sites/Locations grid,
while Sites loses the now-removed flag checkboxes.
- Report annotations (`app/bidconnect-report/annotations.cds`) reference the
  `headquarters` report-view field — no change (view still outputs `headquarters`).
- Controllers with `$expand=...headquarter(code,description)` — unchanged
  (association name preserved).

## 5. HANA / CF deployment impact
- New `Headquarters` HANA table created by the HDI deployer (`gen/db`).
- Fresh deploy: CSVs seed both tables; nothing else needed.
- Existing HANA container with data: the HDI deployer will NOT auto-populate the
  new `Headquarters` table. A one-time data step is required to insert HQ rows
  (from the source chosen in Section 3) before/along with the deploy, so existing
  `headquarter_code` references resolve.
- `Locations` table alter: dropping `isLocation`/`isHeadquarter` columns is a
  destructive column change on HANA — verify HDI handles the drop (may require an
  entry in `undeploy.json` or a table-migration review).

## 6. Suggested implementation order
1. Confirm the Headquarters data source (Section 3) and produce the HQ CSV.
2. DB schema: add `Headquarters`, retarget `headquarter` assocs, drop flags.
3. DB service projection + report-views verification.
4. Seed CSVs (new Headquarters CSV; strip flags from Locations CSV).
5. App external mirror in lock-step.
6. App service projections (replace flag-filtered `Headquarter`).
7. Handler adjustment: `bid-action.js` HQ description lookup (+ Admin import).
8. UI: admin maintenance table, remove flag checkboxes/filters, verify value helps.
9. Build both modules (`cds build --production`), run through the affected flows.

## 7. Open questions for the team
1. Source of Headquarters master data (derive from referenced codes vs EC/CPI list)?
2. Keep exposed projection name `Headquarter` (less UI churn) or rename to
   `Headquarters`?
3. Should `Headquarters` carry the full address block, or just `code` + `name` /
   `description`?
4. Does integration (CPI) need to push/maintain Headquarters, or is it admin-only?
5. Existing-data migration ownership for the HANA container.
