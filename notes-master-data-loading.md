# Master/Lookup Tables — Data Loading Review

## Overview

All lookup/configuration tables in the BidConnect DB have initial CSV seed data deployed via CAP's `db/data/*.csv` convention. Ongoing maintenance is through the AdminService (OData CRUD + CSV import/export actions). There is **no automated integration from SuccessFactors** for any configuration/lookup table — only `Employees` and `Positions` are synced via CPI.

## Tables with Admin CSV Import/Export

The following tables are maintained via the AdminService's `importAdminTable`/`exportAdminTable` actions and have corresponding CSV seed files:

| Entity | Admin Table Key | CSV Filename |
|--------|----------------|--------------|
| HeadquarterBidRights | HEADQUARTER_BID_RIGHTS | BidConnect_Headquarter_Bid_Rights.csv |
| JobLOPs | JOB_LOPS | BidConnect_LOP_Relationships.csv |
| ServiceRepresentativeJobCodes | SERVICE_REP_JOBS | BidConnect_Service_Representative_Jobs.csv |
| VacancyReasons | VACANCY_REASONS | BidConnect_Vacancy_Reasons.csv |
| Locations | SITES | BidConnect_Locations_and_Headquarters.csv |
| BidCodes | BID_CODES | BidConnect_Bid_Codes.csv |
| HowFilledOptions | HOW_FILLED | BidConnect_How_Filled.csv |
| ContractSections | CONTRACT_SECTIONS | BidConnect_Contract_Sections.csv |
| BidUnits | BID_UNITS | BidConnect_Bid_Units.csv |
| Unions | UNIONS | BidConnect_Unions.csv |
| JobCodes | JOB_CODES | BidConnect_Job_Codes.csv |
| PicklistValues | PICKLIST_VALUES | BidConnect_Generic_Picklists.csv |
| ApplicantActions | SOURCE_ACTIONS | BidConnect_Source_Actions.csv |
| ApplicantActionReasons | SOURCE_ACTION_REASONS / EMAIL_ACTION_MAPPING | BidConnect_Source_Action_Reasons.csv |
| NextAvailableActions | SOURCE_NEXT_ACTIONS | BidConnect_Source_Next_Available_Actions.csv |
| RequisitionStatuses | SOURCE_REQUISITION_STATUSES | BidConnect_Source_Requisition_Statuses.csv |
| RequisitionStatusReasons | SOURCE_REQUISITION_STATUS_REASONS | BidConnect_Source_Requisition_Status_Reasons.csv |
| AwardDispositions | SOURCE_AWARD_DISPOSITIONS | BidConnect_Source_Award_Dispositions.csv |
| NextAvailableAwardDispositions | SOURCE_NEXT_AWARD_DISPOSITIONS | BidConnect_Source_Next_Award_Dispositions.csv |
| EmailMainConfigurations | EMAIL_MAIN_CONFIG | BidConnect_Email_Main_Config.csv |
| EmailRecipientGroups | EMAIL_RECIPIENTS | BidConnect_Email_Recipients.csv |
| EmailTextBlocks | EMAIL_TEXT_BLOCKS | BidConnect_Email_Text_Blocks.csv |
| EmailTemplateVariables | EMAIL_VARIABLES | BidConnect_Email_Variable_Dictionary.csv |

## Tables with Rules Studio UI (Admin App)

| Entity | Mechanism |
|--------|-----------|
| BidPriorityRuleSets | Admin Rules Studio — full CRUD via AdminService |
| BidPriorityRules | Admin Rules Studio — full CRUD + CSV import/export via AdminService |
| BidPriorityRuleArchives | Created automatically when rules are committed (immutable snapshots) |

## Tables NOT Loaded by Any Interface

The following table has **no CSV seed data, no AdminService CSV import mapping, and no integration interface**:

| Entity | Issue | Recommendation |
|--------|-------|----------------|
| **JobLevels** | Not in `ADMIN_TABLES` object, no CSV seed file found, not part of CPI Employee/Position sync | Add to AdminService ADMIN_TABLES with CSV import/export, or add to CPI Position sync |

## Tables Loaded via CPI Integration (External Systems)

| Entity | Interface | Source | Direction |
|--------|-----------|--------|-----------|
| Employees | IntegrationService (CPI push) | SuccessFactors EC | Inbound to BidConnect |
| Positions | IntegrationService (CPI push) | SuccessFactors EC | Inbound to BidConnect |

## Tables NOT Synced from External Systems (Manual Only)

All configuration/lookup tables listed above rely on manual Admin maintenance. In a production scenario, if source-of-truth data exists in legacy systems (e.g., the original CJBT mainframe), it should be periodically exported and re-imported via the Admin CSV mechanism. No automated scheduled sync exists for:

- BidCodes (from legacy bidding system)
- ApplicantActions / ApplicantActionReasons (from legacy action configuration)
- Locations / Headquarters (from SuccessFactors Foundation Objects — not currently synced)
- JobCodes (from SuccessFactors Foundation Objects — not currently synced)
- HowFilledOptions / ContractSections (legacy configuration)
- UnionRules (manual business rules)

## Action Items

1. **JobLevels** — Add CSV seed data and AdminService CSV import/export mapping
2. Consider adding CPI integration for **Locations** and **JobCodes** if they change frequently in SuccessFactors
3. Consider adding CPI integration for **BidCodes** if they are maintained in the legacy system
