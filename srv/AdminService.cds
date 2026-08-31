namespace htr.e0006.bidconnect.admin;

using { htr.e0006.bidconnect.service.BidConnectDataService as db } from './external/BidConnectExternalService';

type ConfigurationValidationResult {
  valid       : Boolean;
  scenario    : String(20);
  ruleCount   : Integer;
  errorCount  : Integer;
  warningCount: Integer;
  errors      : LargeString;
  warnings    : LargeString;
  message     : String(1000);
}

type RuleCsvExportResult {
  fileName : String(255);
  csvContent: LargeString;
  rowCount : Integer;
}


type AdminCsvExportResult {
  tableKey      : String(40);
  fileName      : String(255);
  csvContent    : LargeString;
  rowCount      : Integer;
  totalRowCount : Integer;
  truncated     : Boolean;
}

type AdminCsvImportResult {
  success     : Boolean;
  tableKey    : String(40);
  mode        : String(10);
  rowCount    : Integer;
  createdCount: Integer;
  updatedCount: Integer;
  deletedCount: Integer;
  message     : String(1000);
}

type RuleCsvImportResult {
  success     : Boolean;
  scenario    : String(20);
  mode        : String(10);
  rowCount    : Integer;
  createdCount: Integer;
  updatedCount: Integer;
  deletedCount: Integer;
  message     : String(1000);
}


type RuleSetCommitResult {
  success       : Boolean;
  archiveKey    : UUID;
  archiveLabel  : String(180);
  committedAt   : Timestamp;
  committedBy   : String(255);
  committedScenario: String(20);
  ruleCount     : Integer;
  message       : String(1000);
}

type RuleConfigurationSnapshotResult {
  snapshotJson : LargeString;
  capturedAt   : Timestamp;
  ruleCount    : Integer;
}

type RuleConfigurationRestoreResult {
  success          : Boolean;
  restoredRuleCount: Integer;
  message          : String(1000);
}

//@requires: 'Admin'
@cds.server.body_parser.limit: '1mb'
service AdminService @(path: '/odata/v4/admin') {

  entity BidPriorityRuleSets as projection on db.BidPriorityRuleSets;
  entity BidPriorityRules as projection on db.BidPriorityRules;
  @readonly entity BidPriorityRuleArchives as projection on db.BidPriorityRuleArchives;
  entity HeadquarterBidRights as projection on db.HeadquarterBidRights;
  entity JobLOPs as projection on db.JobLOPs;
  entity ServiceRepresentativeJobCodes as projection on db.ServiceRepresentativeJobCodes;

  @readonly entity BidPriorityRuns as projection on db.BidPriorityRuns;
  @readonly entity BidPriorityEvaluations as projection on db.BidPriorityEvaluations;
  @readonly entity EmployeeSnapshots as projection on db.EmployeeSnapshots;
  @readonly entity PostingPositionSnapshots as projection on db.PostingPositionSnapshots;
  entity Employees as projection on db.Employees;
  entity Positions as projection on db.Positions;
  annotate Employees with @Capabilities.DeleteRestrictions: { Deletable: false };
  annotate Positions with @Capabilities.DeleteRestrictions: { Deletable: false };
  entity Requisitions as projection on db.Requisitions;
  entity Postings as projection on db.Postings;
  entity PostingRequisitions as projection on db.PostingRequisitions;
  entity BidSubmissions as projection on db.BidSubmissions;

  entity EmailTemplates as projection on db.EmailTemplates;
  entity EmailMainConfigurations as projection on db.EmailMainConfigurations;
  entity EmailRecipientGroups as projection on db.EmailRecipientGroups;
  entity EmailTextBlocks as projection on db.EmailTextBlocks;
  entity EmailTemplateVariables as projection on db.EmailTemplateVariables;
  @readonly entity EmailLogs as projection on db.EmailLogs;
  entity UnionRules as projection on db.UnionRules;
  entity Locations as projection on db.Locations;
  // Full-CRUD Headquarters maintenance for the admin app (not @readonly).
  entity Headquarters as projection on db.Headquarters;
  entity BidCodes as projection on db.BidCodes;
  entity ApplicantActions as projection on db.ApplicantActions;
  entity ApplicantActionReasons as projection on db.ApplicantActionReasons;
  entity NextAvailableActions as projection on db.NextAvailableActions;
  entity RequisitionStatuses as projection on db.RequisitionStatuses;
  entity RequisitionStatusReasons as projection on db.RequisitionStatusReasons;
  entity AwardDispositions as projection on db.AwardDispositions;
  entity NextAvailableAwardDispositions as projection on db.NextAvailableAwardDispositions;
  entity HowFilledOptions as projection on db.HowFilledOptions;
  entity ContractSections as projection on db.ContractSections;
  entity BidUnits as projection on db.BidUnits;
  entity PicklistValues as projection on db.PicklistValues;
  entity VacancyReasons as projection on db.VacancyReasons;
  entity JobCodes as projection on db.JobCodes;
  entity Unions as projection on db.Unions;

  action movePriorityRule(
    ruleId   : UUID,
    direction: String(10)
  ) returns {
    success : Boolean;
    message : String(500);
    sequence: Integer;
  };

  action reorderPriorityRule(
    ruleId      : UUID,
    targetRuleId: UUID,
    dropPosition: String(10)
  ) returns {
    success : Boolean;
    message : String(500);
    sequence: Integer;
  };


  action capturePriorityRuleConfiguration()
    returns RuleConfigurationSnapshotResult;

  action restorePriorityRuleConfiguration(
    snapshotJson: LargeString
  ) returns RuleConfigurationRestoreResult;

  action commitPriorityRuleSet(
    scenario: String(20)
  ) returns RuleSetCommitResult;

  action exportPriorityRules(
    scenario: String(20)
  ) returns RuleCsvExportResult;

  action importPriorityRules(
    scenario  : String(20),
    csvContent: LargeString,
    mode      : String(10)
  ) returns RuleCsvImportResult;

  action exportAdminTable(
    tableKey : String(40),
    exportAll: Boolean
  ) returns AdminCsvExportResult;

  action importAdminTable(
    tableKey  : String(40),
    csvContent: LargeString,
    mode      : String(10)
  ) returns AdminCsvImportResult;

  action getEmailVariationFactorOptions() returns LargeString;

  action createBidCode(
    StartDt        : Date,
    EndDt          : Date,
    ShortDesc      : String(16),
    LongDesc       : String(40),
    JobId          : Integer,
    BidGrpCd       : String(2),
    HdqtrsCd       : Integer,
    ContractDeptId : Integer,
    FullPartTimeCd : String(2),
    WorkSchedGrpJB : String(8),
    ShiftCd        : String(1),
    JobVacMsg      : String(60)
  ) returns BidCodes;

  function validatePriorityConfiguration(
    scenario: String(20)
  ) returns ConfigurationValidationResult;
}
