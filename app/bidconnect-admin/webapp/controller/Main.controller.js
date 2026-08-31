sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/ui/model/FilterType",
  "sap/ui/model/Sorter",
  "sap/ui/model/json/JSONModel",
  "sap/ui/core/Item",
  "sap/m/MessageBox",
  "sap/m/MessageToast"
], function(Controller, Filter, FilterOperator, FilterType, Sorter, JSONModel, Item, MessageBox, MessageToast) {
  "use strict";

  const UPDATE_GROUP = "adminChanges";
  const PRIORITY_CODE_PATTERN = /^[A-Z0-9]{1,3}$/;
  const LOP_RELATIONSHIP_VALUES = new Set([
    "NOT_IN_LOP", "IN_LOP", "LOP_SAME_OR_HIGHER", "LOP_NEXT_LOWER"
  ]);
  const HEADQUARTERS_AREA_VALUES = new Set(["IN_AREA", "OUT_OF_AREA"]);
  const LOP_OVERRIDE_DISABLED_CHECKS = [
    ["demotionClaimedCheckActive", "demotionClaimedCheck"],
    ["employeeStatusCheckActive", "employeeStatusCheck"],
    ["employeeUnionCheckActive", "employeeUnionCheck"],
    ["employeeFullTimePartTimeCheckActive", "employeeFullTimePartTimeCheck"],
    ["employeeHourlySalariedCheckActive", "employeeHourlySalariedCheck"],
    ["employeePersonnelSubAreaCheckActive", "employeePersonnelSubAreaCheck"],
    ["positionUnionCheckActive", "positionUnionCheck"],
    ["lopPayScaleCheckActive", "lopPayScaleCheck"],
    ["serviceRepresentativeJobCheckActive", "serviceRepresentativeJobCheck"],
    ["minimumMonthsWithCompanyCheckActive", "minimumMonthsWithCompany"],
    ["customCheckCodeActive", "customCheckCode"]
  ];
  const CONFIG_TABLE_DEFINITIONS = {
    HEADQUARTER_BID_RIGHTS: {
      tableId: "headquarterTable",
      searchFields: ["jobCode_code", "laborAgreementDept", "headquarter_code", "personnelSubArea", "bidRightsCode", "sourceOperatorId", "notes"],
      sortOptions: [
        { key: "jobCode_code", text: "Job Code" },
        { key: "laborAgreementDept", text: "Labor Agreement Dept" },
        { key: "headquarter_code", text: "Headquarter" },
        { key: "personnelSubArea", text: "Personnel Subarea" },
        { key: "beginDate", text: "Start Date" },
        { key: "endDate", text: "End Date" },
        { key: "bidRightsCode", text: "Bid Rights Code" },
        { key: "sourceLastUpdatedAt", text: "Last Updated At" }
      ]
    },
    JOB_LOPS: {
      tableId: "lopTable",
      searchFields: ["jobCode_code", "relatedJobCode_code", "direction", "union_code", "payScale", "bidPriorityOverride", "mainLopIndicator", "sourceOperatorId", "referenceNote"],
      sortOptions: [
        { key: "jobCode_code", text: "Posting Job Code" },
        { key: "relatedJobCode_code", text: "Employee Job Code" },
        { key: "direction", text: "Relationship" },
        { key: "union_code", text: "Union" },
        { key: "beginDate", text: "Start Date" },
        { key: "endDate", text: "End Date" },
        { key: "monthsWithCompany", text: "Months With Company" },
        { key: "payScale", text: "Pay Scale" },
        { key: "bidPriorityOverride", text: "Priority Override" },
        { key: "sourceLastUpdatedAt", text: "Last Updated At" }
      ]
    },
    SERVICE_REP_JOBS: {
      tableId: "serviceRepTable",
      searchFields: ["jobCode_code", "notes"],
      sortOptions: [
        { key: "jobCode_code", text: "Job Code" },
        { key: "beginDate", text: "Start Date" },
        { key: "endDate", text: "End Date" },
        { key: "isActive", text: "Active" }
      ]
    }
  };

  const PICKLIST_DEFINITIONS = {
    VACANCY_REASONS: {
      tableId: "vacancyReasonsTable",
      searchFields: ["code", "description"],
      sortOptions: [{key:"code",text:"Code"},{key:"description",text:"Description"}]
    },
    SITES: {
      tableId: "sitesTable",
      searchFields: ["code", "description"],
      sortOptions: [{key:"code",text:"Code"},{key:"description",text:"Description"}]
    },
    HEADQUARTERS: {
      tableId: "headquartersTable",
      searchFields: ["code", "description"],
      sortOptions: [{key:"code",text:"Code"},{key:"description",text:"Description"}]
    },
    BID_CODES: {
      tableId: "bidCodesTable",
      searchFields: ["ShortDesc", "LongDesc", "BidGrpCd", "FullPartTimeCd", "WorkSchedGrpJB", "ShiftCd", "JobVacMsg", "LstUpdOprID"],
      numericSearchFields: ["BidCodeId", "JobId", "HdqtrsCd", "ContractDeptId", "ID"],
      sortOptions: [{key:"BidCodeId",text:"Bid Code ID"},{key:"ShortDesc",text:"Short Description"},{key:"LongDesc",text:"Long Description"},{key:"StartDt",text:"Start Date"},{key:"EndDt",text:"End Date"},{key:"JobId",text:"Job ID"},{key:"HdqtrsCd",text:"Headquarter Code"},{key:"ContractDeptId",text:"Contract Department"},{key:"LstUpdDt",text:"Last Updated"}]
    },
    HOW_FILLED: {
      tableId: "howFilledTable",
      searchFields: ["HowFilledDesc", "LstUpdOprId"],
      numericSearchFields: ["HowFilledCd", "ID"],
      sortOptions: [{key:"HowFilledCd",text:"How Filled Code"},{key:"HowFilledDesc",text:"Description"},{key:"ID",text:"ID"}]
    },
    CONTRACT_SECTIONS: {
      tableId: "contractSectionsTable",
      searchFields: ["ContractSectionCd", "ObsoleteCd", "LstUpdOprId"],
      numericSearchFields: ["PrsnlSubArea", "HowFilledCd", "ID"],
      sortOptions: [{key:"PrsnlSubArea",text:"Personnel Subarea"},{key:"ContractSectionCd",text:"Contract Section"},{key:"HowFilledCd",text:"How Filled Code"},{key:"ID",text:"ID"}]
    },
    BID_UNITS: {
      tableId: "bidUnitsTable",
      searchFields: ["code", "description"],
      sortOptions: [{key:"code",text:"Code"},{key:"description",text:"Description"}]
    },
    UNIONS: {
      tableId: "unionsTable",
      searchFields: ["code", "description"],
      sortOptions: [{key:"code",text:"Code"},{key:"description",text:"Description"}]
    },
    JOB_CODES: {
      tableId: "jobCodesTable",
      searchFields: ["code", "description"],
      sortOptions: [{key:"code",text:"Code"},{key:"description",text:"Description"}]
    },
    PICKLIST_VALUES: {
      tableId: "picklistValuesTable",
      searchFields: ["tableName", "sourceSystem", "code", "description", "parentCode"],
      sortOptions: [{key:"tableName",text:"Picklist Name"},{key:"sourceSystem",text:"Source System"},{key:"code",text:"Code"},{key:"description",text:"Description"},{key:"parentCode",text:"Parent Code"},{key:"isActive",text:"Active"}]
    },
    BIDDER_INSTRUCTIONS: {
      tableId: "picklistValuesTable", tableNameFilter: "BIDDER_INSTRUCTIONS",
      searchFields: ["code", "description", "richText"],
      sortOptions: [{key:"code",text:"Code"},{key:"description",text:"Description"},{key:"isActive",text:"Active"}]
    },
    AWARD_EVENTS: {
      tableId: "picklistValuesTable", tableNameFilter: "AWARD_EVENT",
      searchFields: ["code", "description"],
      sortOptions: [{key:"code",text:"Code"},{key:"description",text:"Description"},{key:"isActive",text:"Active"}]
    },
    AWARD_EVENT_REASONS: {
      tableId: "picklistValuesTable", tableNameFilter: "AWARD_EVENT_REASON",
      searchFields: ["code", "description", "parentCode"],
      sortOptions: [{key:"parentCode",text:"Event"},{key:"code",text:"Reason Code"},{key:"description",text:"Description"},{key:"isActive",text:"Active"}]
    }
  };

  const BID_ACTION_DEFINITIONS = {
    SOURCE_ACTIONS: {
      tableId: "sourceActionsTable",
      searchFields: ["ActionDesc", "LstUpdOprID"],
      numericSearchFields: ["ActionType", "ID"],
      sortOptions: [
        { key: "ActionType", text: "Action Type" },
        { key: "ActionDesc", text: "Description" },
        { key: "LstUpdDt", text: "Last Updated" },
        { key: "ID", text: "ID" }
      ]
    },
    SOURCE_ACTION_REASONS: {
      tableId: "sourceActionReasonsTable",
      searchFields: ["ActionRsn", "ActionRsnDesc", "LstUpdOprID", "CommentRequired"],
      numericSearchFields: ["ActionType", "DisplayOrder", "AwardDispStat", "ID"],
      sortOptions: [
        { key: "ActionType", text: "Action Type" },
        { key: "ActionRsn", text: "Reason Code" },
        { key: "IsFinal", text: "Final" },
        { key: "DisplayOrder", text: "Display Order" },
        { key: "ActionRsnDesc", text: "Description" },
        { key: "LstUpdDt", text: "Last Updated" },
        { key: "ID", text: "ID" }
      ]
    },
    SOURCE_NEXT_ACTIONS: {
      tableId: "sourceNextActionsTable",
      searchFields: ["ActionType", "ActionRsn", "ActionRsn_Next", "LstUpdOprID"],
      numericSearchFields: ["DisplayOrder", "ActionType_Next", "ID"],
      sortOptions: [
        { key: "ActionType", text: "Current Action Type" },
        { key: "ActionRsn", text: "Current Reason" },
        { key: "DisplayOrder", text: "Display Order" },
        { key: "ActionType_Next", text: "Next Action Type" },
        { key: "ActionRsn_Next", text: "Next Reason" },
        { key: "LstUpdDt", text: "Last Updated" },
        { key: "ID", text: "ID" }
      ]
    },
    SOURCE_REQUISITION_STATUSES: {
      tableId: "sourceRequisitionStatusesTable",
      searchFields: ["ReqStatDesc"],
      numericSearchFields: ["ReqStat"],
      sortOptions: [
        { key: "ReqStat", text: "Requisition Status" },
        { key: "ReqStatDesc", text: "Description" }
      ]
    },
    SOURCE_REQUISITION_STATUS_REASONS: {
      tableId: "sourceRequisitionStatusReasonsTable",
      searchFields: ["ReqStatReas", "ReqStatReasDesc"],
      numericSearchFields: ["ReqStat"],
      sortOptions: [
        { key: "ReqStat", text: "Requisition Status" },
        { key: "ReqStatReas", text: "Status Reason" },
        { key: "ReqStatReasDesc", text: "Description" }
      ]
    },
    SOURCE_AWARD_DISPOSITIONS: {
      tableId: "sourceAwardDispositionsTable",
      searchFields: ["AwardDispStatDesc", "ReqStatReas", "DeriveStartDtInd", "SetURADtInd", "HowFilledCd", "Selectable", "LstUpdOprId"],
      numericSearchFields: ["AwardDispStat", "ReqStat", "ID"],
      sortOptions: [
        { key: "AwardDispStat", text: "Award Disposition" },
        { key: "AwardDispStatDesc", text: "Description" },
        { key: "ReqStat", text: "Requisition Status" },
        { key: "HowFilledCd", text: "How Filled" },
        { key: "ID", text: "ID" }
      ]
    },
    SOURCE_NEXT_AWARD_DISPOSITIONS: {
      tableId: "sourceNextAwardDispositionsTable",
      searchFields: ["Selectable", "LstUpdOprId"],
      numericSearchFields: ["CurrentStatus", "NextStatus", "ID"],
      sortOptions: [
        { key: "CurrentStatus", text: "Current Status" },
        { key: "NextStatus", text: "Next Status" },
        { key: "Selectable", text: "Selectable" },
        { key: "ID", text: "ID" }
      ]
    }
  };

  const TEST_DATA_DEFINITIONS = {
    TEST_EMPLOYEES: {
      tableId: "testEmployeesTable",
      searchFields: ["employeeId", "lanId", "legalFirstName", "legalLastName", "preferredName", "workEmail", "personalEmail", "employeeStatus", "employeeEventReason", "employmentType", "employeeClass", "company", "businessUnit", "division", "department", "location_code", "headquarter_code", "costCenter", "supervisor_employeeId", "currentPosition_positionId", "currentJobCode_code", "laborAgreementDept", "personnelArea", "personnelSubArea", "promoDemoArea", "payScaleArea", "payScaleType", "payScaleGroup", "payScaleLevel", "currentShift", "currentWorkSchedule", "careerStage", "recallLayoffStatus", "rehireEligibility", "qualificationProfileId", "requiredCertificationFlags", "licenseExpirationDates", "tieBreakCode", "union_code", "bidUnit_code", "deletedBy", "createdBy", "modifiedBy"],
      sortOptions: [{key:"employeeId",text:"Employee ID"},{key:"legalLastName",text:"Last Name"},{key:"employeeStatus",text:"Status"},{key:"currentJobCode_code",text:"Employee Job Code"},{key:"union_code",text:"Union"},{key:"adjustedServiceDate",text:"Service Date"}]
    },
    TEST_POSITIONS: {
      tableId: "testPositionsTable",
      searchFields: ["positionId", "positionTitle", "postingDescription", "desiredQualifications", "status", "jobCode_code", "jobFamily", "jobSubFamily", "payScaleArea", "payScaleType", "payScaleGroup", "payScaleLevel", "company", "businessUnit", "division", "department", "location_code", "headquarter_code", "promoDemoArea", "costCenter", "manager_employeeId", "union_code", "workSchedule", "regularTemporary", "fullTimePartTime", "incumbent_employeeId", "careerStage", "deletedBy", "createdBy", "modifiedBy"],
      sortOptions: [{key:"positionId",text:"Position ID"},{key:"positionTitle",text:"Title"},{key:"status",text:"Status"},{key:"jobCode_code",text:"Job Code"},{key:"union_code",text:"Union"}]
    },
    TEST_REQUISITIONS: {
      tableId: "testRequisitionsTable",
      searchFields: ["requisitionId", "status", "approvalStatus", "reason", "reasonForVacancy_code", "primaryPosition_positionId", "jobCode_code", "hiringLeader_employeeId", "laborAgreementDept", "promoDemoArea", "postingDescription", "desiredQualifications", "requirements", "workSchedule", "bidCode", "pointOfAssembly", "overDriverVehicleRatio", "staffingConsultant_employeeId", "approvedBy_employeeId", "approvalComments", "deletedBy", "createdBy", "modifiedBy"],
      sortOptions: [{key:"requisitionId",text:"Requisition ID"},{key:"status",text:"Status"},{key:"approvalStatus",text:"Approval"},{key:"primaryPosition_positionId",text:"Position"},{key:"submittedAt",text:"Submitted At"}]
    },
    TEST_POSTINGS: {
      tableId: "testPostingsTable",
      searchFields: ["postingId", "status", "requisition_ID", "jobCode_code", "laborAgreementDept", "postingDescription", "qualificationsSummary", "priorityScenario", "deletedBy", "createdBy", "modifiedBy"],
      sortOptions: [{key:"postingId",text:"Posting ID"},{key:"status",text:"Status"},{key:"postingCloseDateTime",text:"Close Date"},{key:"jobCode_code",text:"Posting Job Code"},{key:"priorityScenario",text:"Scenario"}]
    },
    TEST_POSTING_REQUISITIONS: {
      tableId: "testPostingLinksTable",
      searchFields: ["ID", "posting_ID", "requisition_ID", "deletedBy", "createdBy", "modifiedBy"],
      searchExact: true,
      sortOptions: [{key:"posting_ID",text:"Posting UUID"},{key:"requisition_ID",text:"Requisition UUID"},{key:"isPrimary",text:"Primary"}]
    },
    TEST_BIDS: {
      tableId: "testBidsTable",
      searchFields: ["ID", "bidEventId", "posting_ID", "position_positionId", "employee_employeeId", "submissionProxy", "disposition", "bidPriority", "priorityRun_ID", "priorityRule_ID", "priorityScenario", "priorityStatus", "tieBreakCode", "resumeFileName", "lastAction_ID", "lastActionReason_ID", "deletedBy", "createdBy", "modifiedBy"],
      sortOptions: [{key:"bidEventId",text:"Bid Event ID"},{key:"submissionDateTime",text:"Submitted At"},{key:"employee_employeeId",text:"Employee"},{key:"bidPriority",text:"Priority"},{key:"priorityStatus",text:"Priority Status"}]
    }
  };

  const EMAIL_CONFIG_DEFINITIONS = {
    EMAIL_MAIN_CONFIG: {
      tableId: "emailMainConfigTable",
      searchFields: ["emailType", "variationFactor", "emailDescription", "emTo", "ccRecipients", "bccRecipients", "responseRecipients", "subject", "body", "attachmentCode", "followUpOn", "sourceOperatorId"],
      numericSearchFields: ["importance", "followUpWait", "sourceId"],
      sortOptions: [{key:"emailType",text:"Email Type"},{key:"variationFactor",text:"Variation Factor"},{key:"emailDescription",text:"Description"},{key:"importance",text:"Importance"},{key:"followUpWait",text:"Follow-Up Wait"},{key:"sourceUpdatedAt",text:"Last Updated"},{key:"sourceId",text:"Source ID"}]
    },
    EMAIL_RECIPIENTS: {
      tableId: "emailRecipientsTable",
      searchFields: ["symbolicName", "emailAddress", "createdBy", "modifiedBy"],
      sortOptions: [{key:"symbolicName",text:"Reference Name"},{key:"emailAddress",text:"Email Address"},{key:"modifiedAt",text:"Last Changed"}]
    },
    EMAIL_TEXT_BLOCKS: {
      tableId: "emailTextBlocksTable",
      searchFields: ["symbolicName", "symbolicText", "createdBy", "modifiedBy"],
      sortOptions: [{key:"symbolicName",text:"Symbolic Name"},{key:"modifiedAt",text:"Last Changed"}]
    },
    EMAIL_VARIABLES: {
      tableId: "emailVariablesTable",
      searchFields: ["canonicalName", "displayToken", "aliases", "resolutionType", "resolverKey", "description", "defaultValue"],
      sortOptions: [{key:"canonicalName",text:"Variable"},{key:"resolutionType",text:"Resolution Type"},{key:"resolverKey",text:"Resolver"},{key:"modifiedAt",text:"Last Changed"}]
    },
    EMAIL_ACTION_MAPPING: {
      tableId: "emailActionMappingTable",
      searchFields: ["ActionName", "ActionRsn", "ActionRsnDesc", "EmailType", "EmailMode", "LstUpdOprID"],
      numericSearchFields: ["ActionType"],
      sortOptions: [{key:"ActionName",text:"Action Name"},{key:"ActionRsn",text:"Reason Code"},{key:"ActionRsnDesc",text:"Reason Description"},{key:"EmailType",text:"Email Type"},{key:"EmailMode",text:"Communication Mode"}]
    },
    EMAIL_LOGS: {
      tableId: "emailLogsTable",
      searchFields: ["templateCode", "status", "bidEventId", "actionReasonCode", "actionReasonDescription", "toRecipients", "ccRecipients", "bccRecipients", "subject", "loggedBy"],
      numericSearchFields: ["actionType", "actionReasonId"],
      sortOptions: [{key:"loggedAt",text:"Logged At"},{key:"templateCode",text:"Email Type"},{key:"bidEventId",text:"Bid Event"},{key:"actionType",text:"Action"},{key:"actionReasonId",text:"Reason ID"}]
    }
  };

  // Governed semantic resolver catalog for email-template variables.
  // The UI exposes business-safe resolver choices instead of arbitrary entity/field
  // names, so administrators cannot configure unsupported dynamic data access.
  const EMAIL_VARIABLE_RESOLVER_CATALOG = [
    { key: "__DEFAULT__", resolverKey: "", resolutionType: "DEFAULT", text: "Use configured Default Value" },
    { key: "CTX:bidId", resolverKey: "bidId", resolutionType: "DATA_FIELD", text: "Bid - Internal Bid ID" },
    { key: "CTX:bidEventId", resolverKey: "bidEventId", resolutionType: "DATA_FIELD", text: "Bid - Bid Event ID" },
    { key: "CTX:bidCode", resolverKey: "bidCode", resolutionType: "DATA_FIELD", text: "Requisition - Bid Code" },
    { key: "CTX:actionType", resolverKey: "actionType", resolutionType: "DATA_FIELD", text: "Action - Action Type" },
    { key: "CTX:actionReasonId", resolverKey: "actionReasonId", resolutionType: "DATA_FIELD", text: "Action - Reason ID" },
    { key: "CTX:actionReason", resolverKey: "actionReason", resolutionType: "DATA_FIELD", text: "Action - Reason Code" },
    { key: "CTX:actionReasonDescription", resolverKey: "actionReasonDescription", resolutionType: "DATA_FIELD", text: "Action - Reason Description" },
    { key: "CTX:actionDate", resolverKey: "actionDate", resolutionType: "DERIVED", text: "Action - Last Action Date" },
    { key: "CTX:employeeId", resolverKey: "employeeId", resolutionType: "DATA_FIELD", text: "Employee - Employee ID" },
    { key: "CTX:employeeName", resolverKey: "employeeName", resolutionType: "DERIVED", text: "Employee - Full Name" },
    { key: "CTX:employeeEmail", resolverKey: "employeeEmail", resolutionType: "DATA_FIELD", text: "Employee - Work Email" },
    { key: "CTX:employeeWorkEmail", resolverKey: "employeeWorkEmail", resolutionType: "DATA_FIELD", text: "Employee - Work Email (explicit)" },
    { key: "CTX:employeePersonalEmail", resolverKey: "employeePersonalEmail", resolutionType: "DATA_FIELD", text: "Employee - Personal Email" },
    { key: "CTX:employeeDepartment", resolverKey: "employeeDepartment", resolutionType: "DATA_FIELD", text: "Employee - Department" },
    { key: "CTX:employeeJobCode", resolverKey: "employeeJobCode", resolutionType: "DATA_FIELD", text: "Employee - Current Job Code" },
    { key: "CTX:employeeCurrentJobTitle", resolverKey: "employeeCurrentJobTitle", resolutionType: "DERIVED", text: "Employee - Current Job Title" },
    { key: "CTX:employeeLocation", resolverKey: "employeeLocation", resolutionType: "DATA_FIELD", text: "Employee - Location Code" },
    { key: "CTX:employeeHeadquarter", resolverKey: "employeeHeadquarter", resolutionType: "DATA_FIELD", text: "Employee - Headquarters Code" },
    { key: "CTX:employeeSeniorityDate", resolverKey: "employeeSeniorityDate", resolutionType: "DERIVED", text: "Employee - Seniority/Service Date" },
    { key: "CTX:hireDate", resolverKey: "hireDate", resolutionType: "DATA_FIELD", text: "Employee - Hire Date" },
    { key: "CTX:currentSupervisorName", resolverKey: "currentSupervisorName", resolutionType: "DERIVED", text: "Employee - Current Supervisor Name" },
    { key: "CTX:currentSupervisorEmail", resolverKey: "currentSupervisorEmail", resolutionType: "DERIVED", text: "Employee - Current Supervisor Email" },
    { key: "CTX:positionId", resolverKey: "positionId", resolutionType: "DATA_FIELD", text: "Position - Position ID" },
    { key: "CTX:classALicense", resolverKey: "classALicense", resolutionType: "DERIVED", text: "Position/Requisition - Class A License Requirement" },
    { key: "CTX:postingJobCode", resolverKey: "postingJobCode", resolutionType: "DATA_FIELD", text: "Posting - Job Code" },
    { key: "CTX:postingJobTitle", resolverKey: "postingJobTitle", resolutionType: "DERIVED", text: "Posting - Job Title" },
    { key: "CTX:postingHeadquarterCode", resolverKey: "postingHeadquarterCode", resolutionType: "DATA_FIELD", text: "Posting - Headquarters Code" },
    { key: "CTX:postingLocation", resolverKey: "postingLocation", resolutionType: "DATA_FIELD", text: "Posting - Location Description" },
    { key: "CTX:postingLocationCode", resolverKey: "postingLocationCode", resolutionType: "DATA_FIELD", text: "Posting - Location Code" },
    { key: "CTX:postingFullTimePartTime", resolverKey: "postingFullTimePartTime", resolutionType: "DATA_FIELD", text: "Posting - FT/PT" },
    { key: "CTX:postingDepartment", resolverKey: "postingDepartment", resolutionType: "DERIVED", text: "Posting - Department / Labor Agreement Dept" },
    { key: "CTX:requisitionId", resolverKey: "requisitionId", resolutionType: "DATA_FIELD", text: "Requisition - Requisition ID" },
    { key: "CTX:requirements", resolverKey: "requirements", resolutionType: "DERIVED", text: "Requisition/Position - Requirements" },
    { key: "CTX:desiredQualifications", resolverKey: "desiredQualifications", resolutionType: "DATA_FIELD", text: "Requisition/Position - Desired Qualifications" },
    { key: "CTX:workSchedule", resolverKey: "workSchedule", resolutionType: "DERIVED", text: "Requisition/Position - Work Schedule" },
    { key: "CTX:vacancyReason", resolverKey: "vacancyReason", resolutionType: "DATA_FIELD", text: "Requisition - Vacancy Reason" },
    { key: "CTX:pointOfAssembly", resolverKey: "pointOfAssembly", resolutionType: "DATA_FIELD", text: "Requisition - Point of Assembly" },
    { key: "CTX:overDriverVehicleRatio", resolverKey: "overDriverVehicleRatio", resolutionType: "DATA_FIELD", text: "Requisition - Over Driver / Vehicle Ratio" },
    { key: "CTX:hiringSupervisorName", resolverKey: "hiringSupervisorName", resolutionType: "DERIVED", text: "Requisition - Hiring Supervisor Name" },
    { key: "CTX:hiringSupervisorEmail", resolverKey: "hiringSupervisorEmail", resolutionType: "DERIVED", text: "Requisition - Hiring Supervisor Email" },
    { key: "CTX:staffingConsultantName", resolverKey: "staffingConsultantName", resolutionType: "DERIVED", text: "Requisition - Staffing Consultant Name" },
    { key: "CTX:staffingConsultantEmail", resolverKey: "staffingConsultantEmail", resolutionType: "DATA_FIELD", text: "Requisition - Staffing Consultant Email" },
    { key: "CTX:organizationName", resolverKey: "organizationName", resolutionType: "DATA_FIELD", text: "Organization - Company / Business Unit" },
    { key: "CTX:awardDate", resolverKey: "awardDate", resolutionType: "DERIVED", text: "Award - Award Date" },
    { key: "CTX:reportDate", resolverKey: "reportDate", resolutionType: "DATA_FIELD", text: "Award - Report Date" },
    { key: "CTX:newPayRate", resolverKey: "newPayRate", resolutionType: "DATA_FIELD", text: "Award - New Pay Rate" },
    { key: "CTX:awardNotes", resolverKey: "awardNotes", resolutionType: "DATA_FIELD", text: "Award - Notes" },
    { key: "CTX:awardEventReason", resolverKey: "awardEventReason", resolutionType: "DATA_FIELD", text: "Award - Event Reason" },
    { key: "CTX:contractSection", resolverKey: "contractSection", resolutionType: "DATA_FIELD", text: "Award - Contract Section" },
    { key: "CTX:awardOfferEmailType", resolverKey: "awardOfferEmailType", resolutionType: "DATA_FIELD", text: "Award - Offer Email Selection (Work/Personal)" },
    { key: "CTX:awardOfferEmailTo", resolverKey: "awardOfferEmailTo", resolutionType: "DATA_FIELD", text: "Award - Selected Offer Email Address" },
    { key: "CTX:currentDate", resolverKey: "currentDate", resolutionType: "DERIVED", text: "Derived - Current Date" },
    { key: "CTX:startDate", resolverKey: "startDate", resolutionType: "DERIVED", text: "Derived - Start / Report Date" },
    { key: "CTX:followUpDate", resolverKey: "followUpDate", resolutionType: "DERIVED", text: "Derived - Follow-Up Date" },
    { key: "CTX:controlDate", resolverKey: "controlDate", resolutionType: "DERIVED", text: "Derived - Posting Control/End Date" }
  ];

  return Controller.extend("htr.e0006.bidconnect.admin.controller.Main", {
    _getText: function(sKey, aArgs) {
      var oBundle = this.getView().getModel("i18n").getResourceBundle();
      return oBundle.getText(sKey, aArgs);
    },

    onInit: function() {
      this._currentScenario = "IBEW";
      this._activeTabKey = "rules";
      this._leaveDialogOpen = false;
      this._ruleCommitPromptOpen = false;
      this._commitInProgress = false;
      this._draggedRuleId = null;
      this._emailReferenceLoadPromise = null;
      this._initialEmailReferenceLoadStarted = false;
      this.getView().setModel(new JSONModel({
        editMode: false,
        activeTabKey: "rules",
        currentScenario: "IBEW",
        ruleSetDirty: false,
        latestRuleCommitVisible: false,
        latestRuleCommitText: "",
        latestRuleCommitState: "None",
        latestRuleCommitTooltip: "",
        configTableKey: "HEADQUARTER_BID_RIGHTS",
        configSearch: "",
        configSortField: "jobCode_code",
        configSortDescending: false,
        configSortOptions: CONFIG_TABLE_DEFINITIONS.HEADQUARTER_BID_RIGHTS.sortOptions,
        picklistTableKey: "VACANCY_REASONS",
        picklistSearch: "",
        picklistSortField: "code",
        picklistSortDescending: false,
        picklistSortOptions: PICKLIST_DEFINITIONS.VACANCY_REASONS.sortOptions,
        bidActionTableKey: "SOURCE_ACTIONS",
        bidActionSearch: "",
        bidActionSortField: "ActionType",
        bidActionSortDescending: false,
        bidActionSortOptions: BID_ACTION_DEFINITIONS.SOURCE_ACTIONS.sortOptions,
        todayDate: new Date(Date.now() - (new Date().getTimezoneOffset() * 60000)).toISOString().slice(0, 10),
        ruleSourceOptions: [{ key: "ACTIVE", text: "Active rules (current)" }],
        selectedRuleArchiveKey: "ACTIVE",
        runPostingId: "",
        forceReprocess: false,
        simulationMode: false,
        simulationResults: [],
        simulationEvaluations: [],
        awardAsOfDate: new Date(Date.now() - (new Date().getTimezoneOffset() * 60000)).toISOString().slice(0, 10),
        awardMaxAwards: 500,
        awardSimulationMode: false,
        awardProcessingResults: [],
        testDataTableKey: "TEST_EMPLOYEES",
        testDataSearch: "",
        testDataSortField: "employeeId",
        testDataSortDescending: false,
        testDataSortOptions: TEST_DATA_DEFINITIONS.TEST_EMPLOYEES.sortOptions,
        emailConfigTableKey: "EMAIL_MAIN_CONFIG",
        emailConfigSearch: "",
        emailConfigSortField: "emailType",
        emailConfigSortDescending: false,
        emailConfigSortOptions: EMAIL_CONFIG_DEFINITIONS.EMAIL_MAIN_CONFIG.sortOptions,
        emailCommunicationModes: [
          { key: "REVIEW", text: "Review before logging" },
          { key: "AUTO", text: "Automatic - log without popup" }
        ],
        emailVariableResolverOptions: EMAIL_VARIABLE_RESOLVER_CATALOG.slice()
      }), "ui");
      this.getView().setModel(new JSONModel(this._emptyNewBidCode()), "newBidCode");
      this.getView().setModel(new JSONModel({
        actionNames: {},
        emailTypes: [],
        variationFactorKeys: [{ key: "", text: "Default - no variation" }],
        variationValues: []
      }), "emailRef");
      this.getView().setModel(new JSONModel({ rows: [] }), "emailMapping");
      this._emailMappingContexts = new Map();
      this._bindRuleSet(this._currentScenario);
      this._bindRules(this._currentScenario);
      this._bindEvaluationsForRun("");
      // Rule archive loading is intentionally deferred to onAfterRendering,
      // when the component-provided OData model is guaranteed to be propagated.
      this._beforeUnloadHandler = this._onBeforeUnload.bind(this);
      window.addEventListener("beforeunload", this._beforeUnloadHandler);
      this._standaloneHashHandler = this._onStandaloneHashChange.bind(this);
      if (!(sap.ushell && sap.ushell.Container)) {
        this._lastSafeHash = window.location.hash;
        window.addEventListener("hashchange", this._standaloneHashHandler);
      }
    },

    onAfterRendering: function() {
      // The OData list binding is not guaranteed to exist during onInit.
      // Apply the initial filter once after rendering so rows from other
      // scenarios never appear in the current grid.
      if (!this._initialRuleBindingApplied) {
        this._initialRuleBindingApplied = this._bindRules(this._currentScenario);
      }
      if (!this._initialConfigBindingApplied) {
        this._initialConfigBindingApplied = this._applyConfigSearchAndSort();
      }
      if (!this._initialPicklistBindingApplied) {
        this._initialPicklistBindingApplied = this._applyPicklistSearchAndSort();
      }
      if (!this._initialTestDataBindingApplied) {
        this._initialTestDataBindingApplied = this._applyTestDataSearchAndSort();
      }
      if (!this._initialBidActionBindingApplied) {
        this._initialBidActionBindingApplied = this._applyBidActionSearchAndSort();
      }
      if (!this._ruleArchiveLoaded) {
        this._loadRuleArchiveOptions();
      }
      // Component-provided OData models are fully propagated by this lifecycle point.
      // Preload email reference values here so the mapping tab renders complete on first open.
      if (!this._initialEmailReferenceLoadStarted) {
        this._initialEmailReferenceLoadStarted = true;
        this._ensureEmailReferenceDataLoaded();
      }
    },

    onExit: function() {
      window.removeEventListener("beforeunload", this._beforeUnloadHandler);
      if (this._standaloneHashHandler) {
        window.removeEventListener("hashchange", this._standaloneHashHandler);
      }
      this._setShellDirty(false);
    },

    _getAdminModel: function() {
      return this.getView().getModel();
    },

    _getUiModel: function() {
      return this.getView().getModel("ui");
    },


    _isRuleEffectiveOn: function(bIsActive, sEffectiveFrom, sEffectiveTo, sDate) {
      const sEvaluationDate = String(sDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
      if (bIsActive === false) return false;
      if (sEffectiveFrom && String(sEffectiveFrom).slice(0, 10) > sEvaluationDate) return false;
      if (sEffectiveTo && String(sEffectiveTo).slice(0, 10) < sEvaluationDate) return false;
      return true;
    },

    formatRuleEffectiveness: function(bIsActive, sEffectiveFrom, sEffectiveTo, sDate) {
      return this._isRuleEffectiveOn(bIsActive, sEffectiveFrom, sEffectiveTo, sDate)
        ? "effective"
        : "ineffective";
    },

    formatRuleHighlight: function(bIsActive, sEffectiveFrom, sEffectiveTo, sDate) {
      return this._isRuleEffectiveOn(bIsActive, sEffectiveFrom, sEffectiveTo, sDate)
        ? "Information"
        : "None";
    },

    formatRuleEffectivenessTooltip: function(bIsActive, sEffectiveFrom, sEffectiveTo, sDate) {
      if (this._isRuleEffectiveOn(bIsActive, sEffectiveFrom, sEffectiveTo, sDate)) {
        return "Effective today";
      }
      if (bIsActive === false) return "Not effective: Rule Active is not selected";
      const sEvaluationDate = String(sDate || "").slice(0, 10);
      if (sEffectiveFrom && String(sEffectiveFrom).slice(0, 10) > sEvaluationDate) {
        return `Not effective: starts ${String(sEffectiveFrom).slice(0, 10)}`;
      }
      if (sEffectiveTo && String(sEffectiveTo).slice(0, 10) < sEvaluationDate) {
        return `Not effective: ended ${String(sEffectiveTo).slice(0, 10)}`;
      }
      return "Not effective today";
    },

    formatDateTime: function(sValue) {
      if (!sValue) return "";
      const oDate = new Date(sValue);
      if (Number.isNaN(oDate.getTime())) return String(sValue);
      const mm = String(oDate.getMonth() + 1).padStart(2, "0");
      const dd = String(oDate.getDate()).padStart(2, "0");
      const datePart = `${mm}/${dd}/${oDate.getFullYear()}`;
      const time = oDate.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
      return `${datePart} ${time}`;
    },

    formatRuleChangedAt: function(sLastChangedAt, sModifiedAt, sCreatedAt) {
      return this.formatDateTime(sLastChangedAt || sModifiedAt || sCreatedAt);
    },

    formatChangedBy: function(sLastChangedBy, sModifiedBy, sCreatedBy) {
      return String(sLastChangedBy || sModifiedBy || sCreatedBy || "System");
    },

    formatLopCriterionText: function(sCriterion) {
      const mLabels = {
        NOT_IN_LOP: "NOT IN LOP",
        IN_LOP: "IN LOP",
        LOP_SAME_OR_HIGHER: "LOP SAME OR HIGHER",
        LOP_NEXT_LOWER: "LOP NEXT LOWER"
      };
      return mLabels[String(sCriterion || "").toUpperCase()] || "";
    },

    formatHeadquartersCriterionText: function(sCriterion) {
      const sNormalized = String(sCriterion || "").toUpperCase();
      if (sNormalized === "IN_AREA") return "IN AREA";
      if (sNormalized === "OUT_OF_AREA") return "OUT OF AREA";
      return "";
    },

    formatLopReadonlyCriterion: function(sPrioritySource, sCriterion) {
      return String(sPrioritySource || "").toUpperCase() === "LOP_OVERRIDE"
        ? "IN LOP"
        : this.formatLopCriterionText(sCriterion);
    },

    formatRuleChoiceEditVisible: function(bEditMode, sPrioritySource, bCheckActive) {
      return Boolean(bEditMode) &&
        String(sPrioritySource || "").toUpperCase() === "FIXED" &&
        Boolean(bCheckActive);
    },

    formatRuleChoiceDisplayVisible: function(bEditMode, sPrioritySource, bCheckActive) {
      const sSource = String(sPrioritySource || "").toUpperCase();
      return sSource === "LOP_OVERRIDE" ||
        (!Boolean(bEditMode) && sSource === "FIXED" && Boolean(bCheckActive));
    },

    formatHeadquartersReadonlyCriterion: function(sPrioritySource, sCriterion) {
      return String(sPrioritySource || "").toUpperCase() === "LOP_OVERRIDE"
        ? "IN AREA"
        : this.formatHeadquartersCriterionText(sCriterion);
    },

    formatRuleOperatorLabel: function(sOperator) {
      const mOperatorLabels = {
        EQUALS: "Equals",
        NOT_EQUALS: "Does Not Equal",
        BEGINS_WITH: "Begins With",
        CONTAINS: "Contains"
      };
      return mOperatorLabels[String(sOperator || "EQUALS").toUpperCase()] || "Equals";
    },

    formatRuleConditionText: function(sOperator, sValue) {
      const sText = String(sValue || "").trim();
      if (!sText) return "";
      return `${this.formatRuleOperatorLabel(sOperator)}: ${sText}`;
    },

    formatRuleDate: function(sValue) {
      if (!sValue) return "";
      const sDate = String(sValue).slice(0, 10);
      const oDate = new Date(`${sDate}T00:00:00`);
      if (Number.isNaN(oDate.getTime())) return sDate;
      const mm = String(oDate.getMonth() + 1).padStart(2, "0");
      const dd = String(oDate.getDate()).padStart(2, "0");
      return `${mm}/${dd}/${oDate.getFullYear()}`;
    },

    _loadRuleArchiveOptions: async function(bForceReload) {
      if (this._ruleArchiveLoadPromise && !bForceReload) {
        return this._ruleArchiveLoadPromise;
      }

      const fnLoad = async function() {
        const oUiModel = this._getUiModel();
        const oAdminModel = this._getAdminModel();
        const aOptions = [{ key: "ACTIVE", text: "Active rules (current)" }];
        if (!oAdminModel || typeof oAdminModel.getMetaModel !== "function") {
          oUiModel.setProperty("/latestRuleCommitVisible", false);
          return aOptions;
        }
        try {
          // Wait for the OData V4 metadata before requesting archives. Calling
          // requestContexts during onInit can otherwise produce a false empty
          // result while the application is still bootstrapping.
          await oAdminModel.getMetaModel().requestObject("/");
          const oBinding = oAdminModel.bindList(
            "/BidPriorityRuleArchives",
            null,
            [new Sorter("committedAt", true)],
            null,
            { $select: "ID,archiveLabel,committedAt,committedBy,committedScenario,ruleCount" }
          );
          const aContexts = await oBinding.requestContexts(0, 200);
          const aArchives = aContexts.map(function(oContext) { return oContext.getObject(); });
          aArchives.forEach(function(oArchive) {
            aOptions.push({
              key: oArchive.ID,
              text: `${oArchive.archiveLabel} - ${oArchive.committedBy || "System"}`
            });
          });

          const oLatest = aArchives[0];
          if (oLatest) {
            const sCommittedAt = this.formatDateTime(oLatest.committedAt);
            const sCommittedBy = oLatest.committedBy || "System";
            oUiModel.setProperty("/latestRuleCommitText", `Active Rule Set committed ${sCommittedAt}`);
            oUiModel.setProperty("/latestRuleCommitState", "Success");
            oUiModel.setProperty("/latestRuleCommitTooltip", `${oLatest.archiveLabel} · committed by ${sCommittedBy}`);
          } else {
            oUiModel.setProperty("/latestRuleCommitText", "No committed Rule Set archive exists");
            oUiModel.setProperty("/latestRuleCommitState", "Warning");
            oUiModel.setProperty("/latestRuleCommitTooltip", "Commit the complete Union Rule Set to establish the first governed checkpoint.");
          }
          oUiModel.setProperty("/latestRuleCommitVisible", true);
          oUiModel.setProperty("/ruleSourceOptions", aOptions);
          const sSelectedKey = oUiModel.getProperty("/selectedRuleArchiveKey");
          if (!aOptions.some(function(oOption) { return oOption.key === sSelectedKey; })) {
            oUiModel.setProperty("/selectedRuleArchiveKey", "ACTIVE");
          }
          this._ruleArchiveLoaded = true;
          return aOptions;
        } catch (oError) {
          // Do not claim that the active Rule Set was never committed when the
          // archive request itself failed. Keep the status hidden and retry once
          // after rendering/metadata bootstrap.
          this._ruleArchiveLoaded = false;
          oUiModel.setProperty("/latestRuleCommitVisible", false);
          console.warn("Union Rule archives could not be loaded.", oError);
          return aOptions;
        }
      }.bind(this);

      this._ruleArchiveLoadPromise = fnLoad();
      try {
        return await this._ruleArchiveLoadPromise;
      } finally {
        this._ruleArchiveLoadPromise = null;
      }
    },

    _isEditMode: function() {
      const oUiModel = this._getUiModel();
      return Boolean(oUiModel && oUiModel.getProperty("/editMode"));
    },

    _setEditMode: function(bEditMode) {
      const oUiModel = this._getUiModel();
      oUiModel.setProperty("/editMode", Boolean(bEditMode));
      // Force cloned table-row controls to immediately receive the new mode.
      // This prevents stale interactive controls after Commit, Save, or Cancel.
      oUiModel.updateBindings(true);
      this._syncShellDirty();
    },

    _hasPendingChanges: function() {
      const oModel = this._getAdminModel();
      return Boolean(oModel && oModel.hasPendingChanges(UPDATE_GROUP));
    },

    _isRuleSetDirty: function() {
      return Boolean(this._getUiModel().getProperty("/ruleSetDirty"));
    },

    _hasUnsavedRuleChanges: function() {
      return this._isEditMode() && (this._isRuleSetDirty() || this._hasPendingChanges());
    },

    _markRuleSetDirty: function() {
      if (!this._isEditMode()) return;
      this._getUiModel().setProperty("/ruleSetDirty", true);
      this._syncShellDirty();
    },

    _rejectReadOnlyRuleChange: function() {
      if (this._isEditMode()) return false;
      const oModel = this._getAdminModel();
      if (oModel && oModel.hasPendingChanges(UPDATE_GROUP)) {
        oModel.resetChanges(UPDATE_GROUP);
      }
      this._getUiModel().setProperty("/ruleSetDirty", false);
      this._refreshConfigurationBindings();
      this._syncShellDirty();
      MessageToast.show(this._getText("selectEditBeforeChanging"));
      return true;
    },

    _discardReadOnlyPendingChanges: function() {
      if (this._isEditMode()) return false;
      const oModel = this._getAdminModel();
      const bHadPendingChanges = Boolean(oModel && oModel.hasPendingChanges(UPDATE_GROUP));
      if (bHadPendingChanges) {
        oModel.resetChanges(UPDATE_GROUP);
        this._refreshConfigurationBindings();
      }
      if (this._isRuleSetDirty()) {
        this._getUiModel().setProperty("/ruleSetDirty", false);
      }
      this._syncShellDirty();
      return bHadPendingChanges;
    },

    _flushRuleWorkingChanges: async function() {
      const oModel = this._getAdminModel();
      if (!oModel || !oModel.hasPendingChanges(UPDATE_GROUP)) {
        return false;
      }

      await oModel.submitBatch(UPDATE_GROUP);
      if (oModel.hasPendingChanges(UPDATE_GROUP)) {
        throw new Error("One or more Rule changes were rejected. Review field messages and try again.");
      }

      // Persist the working configuration without creating an archive. The
      // governed archive is created only by Commit Rule Set.
      this._markRuleSetDirty();
      return true;
    },

    _clearRuleSetDirty: function() {
      this._getUiModel().setProperty("/ruleSetDirty", false);
      this._syncShellDirty();
    },

    _clearRuleEditBaseline: function() {
      this._ruleEditBaselineSnapshotJson = "";
      this._ruleEditBaselineCapturedAt = "";
    },

    _captureRuleEditBaseline: async function() {
      if (this._ruleEditBaselineSnapshotJson) return true;
      const oOperation = this._getAdminModel().bindContext("/capturePriorityRuleConfiguration(...)");
      await oOperation.execute();
      const oResult = oOperation.getBoundContext().getObject() || {};
      if (!oResult.snapshotJson) {
        throw new Error("The current Union Rule configuration could not be captured before editing.");
      }
      this._ruleEditBaselineSnapshotJson = oResult.snapshotJson;
      this._ruleEditBaselineCapturedAt = oResult.capturedAt || new Date().toISOString();
      return true;
    },

    _ensureRuleEditBaseline: async function() {
      if (!this._isEditMode() || this._activeTabKey !== "rules") return true;
      return this._captureRuleEditBaseline();
    },

    _restoreRuleEditBaseline: async function() {
      const oModel = this._getAdminModel();
      if (oModel && oModel.hasPendingChanges(UPDATE_GROUP)) {
        oModel.resetChanges(UPDATE_GROUP);
      }
      if (this._ruleEditBaselineSnapshotJson) {
        const oOperation = oModel.bindContext("/restorePriorityRuleConfiguration(...)");
        oOperation.setParameter("snapshotJson", this._ruleEditBaselineSnapshotJson);
        await oOperation.execute();
      }
      this._clearRuleSetDirty();
      this._clearRuleEditBaseline();
      this._refreshConfigurationBindings();
      this._bindRuleSet(this._currentScenario);
      this._bindRules(this._currentScenario);
      return true;
    },

    _setShellDirty: function(bDirty) {
      try {
        if (sap.ushell && sap.ushell.Container && sap.ushell.Container.setDirtyFlag) {
          sap.ushell.Container.setDirtyFlag(Boolean(bDirty));
        }
      } catch (oError) {
        // Standalone preview does not provide the FLP shell service.
      }
    },

    _syncShellDirty: function() {
      this._setShellDirty(this._hasPendingChanges() || this._isRuleSetDirty());
    },

    _markDirty: function() {
      this._syncShellDirty();
    },

    _clearDirty: function() {
      this._syncShellDirty();
    },

    _onBeforeUnload: function(oEvent) {
      if (!this._hasPendingChanges() && !this._isRuleSetDirty()) {
        return undefined;
      }
      oEvent.preventDefault();
      oEvent.returnValue = "";
      return "";
    },

    _onStandaloneHashChange: function() {
      const sRequestedHash = window.location.hash;
      if (this._allowHashNavigation) {
        this._allowHashNavigation = false;
        this._lastSafeHash = sRequestedHash;
        return;
      }
      if ((!this._hasPendingChanges() && !this._isRuleSetDirty()) || sRequestedHash === this._lastSafeHash) {
        this._lastSafeHash = sRequestedHash;
        return;
      }

      const sSafeHash = this._lastSafeHash;
      window.history.replaceState(null, document.title, window.location.pathname + window.location.search + sSafeHash);

      if (this._activeTabKey === "rules" && this._hasUnsavedRuleChanges()) {
        this._confirmRuleCommitBeforeNavigation().then(async function(sDecision) {
          if (sDecision !== "COMMIT") return;
          const bCommitted = await this._commitCurrentRuleSet();
          if (!bCommitted) return;
          this._allowHashNavigation = true;
          window.location.hash = sRequestedHash;
        }.bind(this));
        return;
      }

      this._confirmLeaveInProgress().then(function(bLeave) {
        if (!bLeave) return;
        this._discardPendingChanges();
        this._setEditMode(false);
        this._allowHashNavigation = true;
        window.location.hash = sRequestedHash;
      }.bind(this));
    },

    _confirmLeaveInProgress: function() {
      if (this._leaveDialogOpen) {
        return Promise.resolve(false);
      }
      this._leaveDialogOpen = true;
      return new Promise(function(resolve) {
        MessageBox.warning(
          "You have an in-progress BidConnect Admin edit operation. Leaving this screen will discard unsaved changes.",
          {
            title: "Leave In-Progress Work?",
            actions: ["Leave Page", "Stay on Page"],
            emphasizedAction: "Stay on Page",
            onClose: function(sAction) {
              this._leaveDialogOpen = false;
              resolve(sAction === "Leave Page");
            }.bind(this)
          }
        );
      }.bind(this));
    },

    _confirmRuleCommitBeforeNavigation: function(bAllowDiscard) {
      if (this._ruleCommitPromptOpen || this._commitInProgress) {
        return Promise.resolve("CONTINUE");
      }
      this._ruleCommitPromptOpen = true;
      const aActions = bAllowDiscard
        ? ["Commit Rule Set", "Discard All Changes", "Continue Editing"]
        : ["Commit Rule Set", "Continue Editing"];
      return new Promise(function(resolve) {
        MessageBox.information(
          bAllowDiscard
            ? "Choose Commit Rule Set to publish and archive the complete change set, Discard All Changes to restore the Rule configuration that was active when Edit began, or Continue Editing."
            : "Have all Union Rule changes been completed? Commit the latest Rule Set before leaving, or continue editing until the full change set is ready.",
          {
            title: "Commit Union Rule Changes?",
            actions: aActions,
            emphasizedAction: "Commit Rule Set",
            onClose: function(sAction) {
              this._ruleCommitPromptOpen = false;
              if (sAction === "Commit Rule Set") return resolve("COMMIT");
              if (sAction === "Discard All Changes") return resolve("DISCARD");
              resolve("CONTINUE");
            }.bind(this)
          }
        );
      }.bind(this));
    },

    _discardPendingChanges: function() {
      const oModel = this._getAdminModel();
      if (oModel && oModel.hasPendingChanges(UPDATE_GROUP)) {
        oModel.resetChanges(UPDATE_GROUP);
      }
      this._refreshConfigurationBindings();
    },

    onEdit: async function() {
      const oPage = this.byId("adminPage");
      oPage.setBusy(true);
      try {
        // A read-only page must never carry a working OData change set into a
        // new edit session. Clear any stale client-side mutation first.
        this._discardReadOnlyPendingChanges();
        if (this._activeTabKey === "rules") {
          await this._captureRuleEditBaseline();
        }
        this._setEditMode(true);
        MessageToast.show(this._getText("editModeEnabled"));
      } catch (oError) {
        MessageBox.error(this._messageFromError(oError));
      } finally {
        oPage.setBusy(false);
      }
    },

    onCancelEdit: function() {
      if (this._activeTabKey === "rules") {
        if (!this._hasUnsavedRuleChanges()) {
          this._clearRuleEditBaseline();
          this._setEditMode(false);
          MessageToast.show(this._getText("editCancelledNoChanges"));
          return;
        }
        this._confirmRuleCommitBeforeNavigation(true).then(async function(sDecision) {
          if (sDecision === "COMMIT") {
            await this._commitCurrentRuleSet();
            return;
          }
          if (sDecision === "DISCARD") {
            const oPage = this.byId("adminPage");
            oPage.setBusy(true);
            try {
              await this._restoreRuleEditBaseline();
              this._setEditMode(false);
              MessageToast.show(this._getText("allRuleChangesDiscarded"));
            } catch (oError) {
              MessageBox.error(this._messageFromError(oError));
            } finally {
              oPage.setBusy(false);
            }
          }
        }.bind(this));
        return;
      }

      const fnExitEdit = function() {
        this._discardPendingChanges();
        this._setEditMode(false);
        MessageToast.show(this._getText("editCancelled"));
      }.bind(this);

      if (!this._hasPendingChanges()) {
        fnExitEdit();
        return;
      }

      MessageBox.warning(this._getText("discardUnsavedChangesConfirm"), {
        title: this._getText("cancelEditTitle"),
        actions: ["Discard Changes", "Continue Editing"],
        emphasizedAction: "Continue Editing",
        onClose: function(sAction) {
          if (sAction === "Discard Changes") {
            fnExitEdit();
          }
        }
      });
    },

    _activateAdminTab: function(sKey, oTabBar) {
      this._activeTabKey = sKey;
      this._getUiModel().setProperty("/activeTabKey", sKey);
      if (oTabBar) oTabBar.setSelectedKey(sKey);
      if (sKey === "emails") {
        this._ensureEmailReferenceDataLoaded();
      }
    },

    onAdminTabSelect: function(oEvent) {
      this._discardReadOnlyPendingChanges();
      const sRequestedKey = oEvent.getParameter("key");
      const oTabBar = oEvent.getSource();
      if (!sRequestedKey || sRequestedKey === this._activeTabKey) {
        return;
      }

      if (this._activeTabKey === "rules" && this._hasUnsavedRuleChanges()) {
        oTabBar.setSelectedKey(this._activeTabKey);
        this._confirmRuleCommitBeforeNavigation().then(async function(sDecision) {
          if (sDecision !== "COMMIT") return;
          const bCommitted = await this._commitCurrentRuleSet();
          if (bCommitted) this._activateAdminTab(sRequestedKey, oTabBar);
        }.bind(this));
        return;
      }

      if (!this._hasPendingChanges()) {
        if (sRequestedKey === "rules" && this._isEditMode() && !this._ruleEditBaselineSnapshotJson) {
          oTabBar.setSelectedKey(this._activeTabKey);
          const oPage = this.byId("adminPage");
          oPage.setBusy(true);
          this._captureRuleEditBaseline()
            .then(function() { this._activateAdminTab(sRequestedKey, oTabBar); }.bind(this))
            .catch(function(oError) { MessageBox.error(this._messageFromError(oError)); }.bind(this))
            .finally(function() { oPage.setBusy(false); });
          return;
        }
        this._activateAdminTab(sRequestedKey, oTabBar);
        return;
      }

      oTabBar.setSelectedKey(this._activeTabKey);
      this._confirmLeaveInProgress().then(function(bLeave) {
        if (!bLeave) return;
        this._discardPendingChanges();
        this._setEditMode(false);
        this._activateAdminTab(sRequestedKey, oTabBar);
      }.bind(this));
    },

    onConfigurationChanged: function() {
      this._markDirty();
    },

    onRuleConfigurationChanged: function() {
      if (this._rejectReadOnlyRuleChange()) return;
      this._markRuleSetDirty();
    },

    onRulePrioritySourceChange: function(oEvent) {
      if (this._rejectReadOnlyRuleChange()) return;
      const oSelect = oEvent.getSource();
      const oContext = oSelect.getBindingContext();
      if (!oContext) return;

      const sSource = String(oEvent.getParameter("selectedItem")
        ? oEvent.getParameter("selectedItem").getKey()
        : oSelect.getSelectedKey() || "FIXED").toUpperCase();
      oContext.setProperty("prioritySource", sSource, UPDATE_GROUP);

      if (sSource === "LOP_OVERRIDE") {
        oContext.setProperty("priorityCode", null, UPDATE_GROUP);
        LOP_OVERRIDE_DISABLED_CHECKS.forEach(function(aDefinition) {
          oContext.setProperty(aDefinition[0], false, UPDATE_GROUP);
          oContext.setProperty(aDefinition[1], null, UPDATE_GROUP);
        });
        oContext.setProperty("lopRelationshipCheckActive", true, UPDATE_GROUP);
        oContext.setProperty("lopRelationshipCheck", "IN_LOP", UPDATE_GROUP);
        oContext.setProperty("headquartersAreaCheckActive", true, UPDATE_GROUP);
        oContext.setProperty("headquartersAreaCheck", "IN_AREA", UPDATE_GROUP);
      } else {
        // Derived selections do not become Fixed checks implicitly. The user
        // activates each Fixed check explicitly and then chooses its criterion.
        oContext.setProperty("lopRelationshipCheckActive", false, UPDATE_GROUP);
        oContext.setProperty("lopRelationshipCheck", null, UPDATE_GROUP);
        oContext.setProperty("headquartersAreaCheckActive", false, UPDATE_GROUP);
        oContext.setProperty("headquartersAreaCheck", null, UPDATE_GROUP);
      }

      this._markRuleSetDirty();
    },

    _onRuleChoiceCheckToggle: function(oEvent, sActiveProperty, sValueProperty, sDefaultValue, oAllowedValues) {
      if (this._rejectReadOnlyRuleChange()) return;
      const oCheckBox = oEvent.getSource();
      const oContext = oCheckBox.getBindingContext();
      if (!oContext) return;

      const bSelected = Boolean(oEvent.getParameter("selected"));
      const sCurrentValue = String(oContext.getProperty(sValueProperty) || "").toUpperCase();
      const sSelectedValue = bSelected && oAllowedValues.has(sCurrentValue)
        ? sCurrentValue
        : (bSelected ? sDefaultValue : null);

      // Keep the activation flag and criterion in the same deferred OData
      // change set. This prevents an active flag from surviving after its
      // selected value has been cleared.
      oContext.setProperty(sActiveProperty, bSelected, UPDATE_GROUP);
      oContext.setProperty(sValueProperty, sSelectedValue, UPDATE_GROUP);
      this._markRuleSetDirty();
    },

    onLopRelationshipCheckToggle: function(oEvent) {
      this._onRuleChoiceCheckToggle(
        oEvent,
        "lopRelationshipCheckActive",
        "lopRelationshipCheck",
        "IN_LOP",
        LOP_RELATIONSHIP_VALUES
      );
    },

    onHeadquartersAreaCheckToggle: function(oEvent) {
      this._onRuleChoiceCheckToggle(
        oEvent,
        "headquartersAreaCheckActive",
        "headquartersAreaCheck",
        "IN_AREA",
        HEADQUARTERS_AREA_VALUES
      );
    },

    _handlePriorityCodeChange: function(oEvent) {
      const oInput = oEvent.getSource();
      const sCode = String(oInput.getValue() || "").trim().toUpperCase().slice(0, 3);
      const oValueBinding = oInput.getBinding("value");
      const oContext = oInput.getBindingContext();
      const sValuePath = oValueBinding && oValueBinding.getPath();
      if (oContext && sValuePath) {
        oContext.setProperty(sValuePath, sCode || null, UPDATE_GROUP);
      }
      if (sCode && !PRIORITY_CODE_PATTERN.test(sCode)) {
        oInput.setValueState("Error");
        oInput.setValueStateText("Use 1 to 3 characters: A-Z or 0-9.");
      } else {
        oInput.setValueState("None");
      }
      this._markDirty();
    },

    onPriorityCodeChange: function(oEvent) {
      this._handlePriorityCodeChange(oEvent);
    },

    onRulePriorityCodeChange: function(oEvent) {
      if (this._rejectReadOnlyRuleChange()) return;
      this._handlePriorityCodeChange(oEvent);
      this._markRuleSetDirty();
    },

    _commitCurrentRuleSet: async function() {
      if (this._commitInProgress) return false;
      this._commitInProgress = true;
      const oPage = this.byId("adminPage");
      const oModel = this._getAdminModel();
      oPage.setBusy(true);
      try {
        if (this._hasPendingChanges()) {
          await oModel.submitBatch(UPDATE_GROUP);
          if (oModel.hasPendingChanges(UPDATE_GROUP)) {
            throw new Error("One or more Rule changes were rejected. Review field messages and try again.");
          }
        }
        const oOperation = oModel.bindContext("/commitPriorityRuleSet(...)");
        oOperation.setParameter("scenario", this._currentScenario);
        await oOperation.execute();
        const oResult = oOperation.getBoundContext().getObject();
        this._refreshConfigurationBindings();
        await this._loadRuleArchiveOptions(true);
        this._clearRuleSetDirty();
        this._clearRuleEditBaseline();
        this._setEditMode(false);
        MessageBox.success(
          `${oResult.message}\nArchive: ${oResult.archiveLabel}\nCommitted by: ${oResult.committedBy}`,
          { title: "Union Rule Set Committed" }
        );
        return true;
      } catch (oError) {
        this._syncShellDirty();
        MessageBox.error(this._messageFromError(oError));
        return false;
      } finally {
        oPage.setBusy(false);
        this._commitInProgress = false;
      }
    },

    _bindRuleSet: function(sScenario) {
      const sEscapedScenario = String(sScenario || "").replace(/'/g, "''");
      this.byId("ruleSetForm").bindElement({
        path: `/BidPriorityRuleSets('${sEscapedScenario}')`,
        parameters: {
          $$updateGroupId: UPDATE_GROUP
        }
      });
    },

    _bindRules: function(sScenario) {
      const oTable = this.byId("rulesTable");
      const oBinding = oTable && oTable.getBinding("items");
      if (!oBinding) {
        return false;
      }
      oTable.removeSelections(true);
      oBinding.filter([new Filter("ruleSet_scenario", FilterOperator.EQ, sScenario)], FilterType.Application);
      oBinding.sort([new Sorter("sequence", false)]);
      return true;
    },

    onScenarioChange: function(oEvent) {
      this._discardReadOnlyPendingChanges();
      const sRequestedScenario = oEvent.getSource().getSelectedKey();
      if (sRequestedScenario === this._currentScenario) {
        return;
      }

      const fnSwitchScenario = function() {
        this._currentScenario = sRequestedScenario;
        this._getUiModel().setProperty("/currentScenario", sRequestedScenario);
        this._bindRuleSet(sRequestedScenario);
        this._bindRules(sRequestedScenario);
      }.bind(this);

      if (!this._hasUnsavedRuleChanges()) {
        fnSwitchScenario();
        return;
      }

      this._getUiModel().setProperty("/currentScenario", this._currentScenario);
      this._confirmRuleCommitBeforeNavigation().then(async function(sDecision) {
        if (sDecision !== "COMMIT") return;
        const bCommitted = await this._commitCurrentRuleSet();
        if (bCommitted) {
          fnSwitchScenario();
        }
      }.bind(this));
    },

    onRuleSelectionChange: function() {
      // Selection is consumed by move/delete actions.
    },

    _selectedRuleContext: function() {
      const oItem = this.byId("rulesTable").getSelectedItem();
      return oItem ? oItem.getBindingContext() : null;
    },

    _ruleContextFromControl: function(oControl) {
      let oCurrent = oControl;
      while (oCurrent) {
        if (oCurrent.getBindingContext) {
          const oContext = oCurrent.getBindingContext();
          if (oContext && oContext.getProperty("ID")) {
            return oContext;
          }
        }
        oCurrent = oCurrent.getParent && oCurrent.getParent();
      }
      return null;
    },

    onRuleDragStart: function(oEvent) {
      if (!this._isEditMode()) {
        oEvent.preventDefault();
        return;
      }
      const oDragSession = oEvent.getParameter("dragSession");
      const oDragControl = oEvent.getParameter("target") ||
        (oDragSession && oDragSession.getDragControl && oDragSession.getDragControl());
      const oContext = this._ruleContextFromControl(oDragControl);
      const sRuleId = oContext && oContext.getProperty("ID");
      if (!sRuleId) {
        oEvent.preventDefault();
        return;
      }

      this._draggedRuleId = sRuleId;
      if (oDragSession && oDragSession.setComplexData) {
        oDragSession.setComplexData("bidConnectPriorityRule", {
          ruleId: sRuleId,
          scenario: oContext.getProperty("ruleSet_scenario")
        });
      }
    },

    onRuleDrop: async function(oEvent) {
      if (!this._isEditMode()) {
        return;
      }
      const oDragSession = oEvent.getParameter("dragSession");
      const oSessionData = oDragSession && oDragSession.getComplexData &&
        oDragSession.getComplexData("bidConnectPriorityRule");
      const oDraggedContext = this._ruleContextFromControl(
        oEvent.getParameter("draggedControl") ||
        (oDragSession && oDragSession.getDragControl && oDragSession.getDragControl())
      );
      const oDroppedContext = this._ruleContextFromControl(oEvent.getParameter("droppedControl"));
      const sDraggedId = oSessionData && oSessionData.ruleId ||
        oDraggedContext && oDraggedContext.getProperty("ID") ||
        this._draggedRuleId;
      const sTargetId = oDroppedContext && oDroppedContext.getProperty("ID");
      const sDropPosition = String(oEvent.getParameter("dropPosition") || "Before").toUpperCase();
      this._draggedRuleId = null;

      if (!sDraggedId || !sTargetId || sDraggedId === sTargetId) {
        return;
      }
      if (oSessionData && oSessionData.scenario && oSessionData.scenario !== this._currentScenario) {
        MessageBox.error(this._getText("rulesOnlyInCurrentScenario"));
        return;
      }

      const oPage = this.byId("adminPage");
      oPage.setBusy(true);
      try {
        await this._flushRuleWorkingChanges();
        const oOperation = this._getAdminModel().bindContext("/reorderPriorityRule(...)");
        oOperation.setParameter("ruleId", sDraggedId);
        oOperation.setParameter("targetRuleId", sTargetId);
        oOperation.setParameter("dropPosition", sDropPosition === "AFTER" ? "AFTER" : "BEFORE");
        await oOperation.execute();
        const oResult = oOperation.getBoundContext().getObject();
        const oTable = this.byId("rulesTable");
        const oBinding = oTable.getBinding("items");
        oTable.removeSelections(true);
        await Promise.resolve(oBinding.refresh());
        this._bindRules(this._currentScenario);
        MessageToast.show(oResult.message || "Rule reordered.");
        this._markRuleSetDirty();
      } catch (oError) {
        MessageBox.error(this._messageFromError(oError));
      } finally {
        oPage.setBusy(false);
      }
    },

    onAddRule: async function() {
      const oBinding = this.byId("rulesTable").getBinding("items");
      const iLength = Math.min(oBinding.getLength() || 0, 1000);
      const aContexts = await oBinding.requestContexts(0, iLength);
      const iMaxSequence = aContexts.reduce(function(iMax, oContext) {
        return Math.max(iMax, Number(oContext.getProperty("sequence") || 0));
      }, 0);
      const oRuleSetContext = this.byId("ruleSetForm").getBindingContext();
      const sEffectiveFrom = oRuleSetContext && oRuleSetContext.getProperty("effectiveFrom") || null;
      const sEffectiveTo = oRuleSetContext && oRuleSetContext.getProperty("effectiveTo") || null;
      oBinding.create({
        ruleSet_scenario: this._currentScenario,
        sequence: iMaxSequence + 10,
        description: "New priority rule",
        prioritySource: "FIXED",
        priorityCode: null,
        effectiveFrom: sEffectiveFrom,
        effectiveTo: sEffectiveTo,
        demotionClaimedCheckActive: false,
        employeeStatusCheckActive: false,
        employeeStatusCheckOperator: "EQUALS",
        employeeUnionCheckActive: false,
        employeeUnionCheckOperator: "EQUALS",
        employeeFullTimePartTimeCheckActive: false,
        employeeFullTimePartTimeCheckOperator: "EQUALS",
        employeeHourlySalariedCheckActive: false,
        employeeHourlySalariedCheckOperator: "EQUALS",
        employeePersonnelSubAreaCheckActive: false,
        employeePersonnelSubAreaCheckOperator: "EQUALS",
        positionUnionCheckActive: false,
        positionUnionCheckOperator: "EQUALS",
        lopRelationshipCheckActive: false,
        lopRelationshipCheckOperator: "EQUALS",
        lopPayScaleCheckActive: false,
        lopPayScaleCheckOperator: "EQUALS",
        headquartersAreaCheckActive: false,
        headquartersAreaCheckOperator: "EQUALS",
        serviceRepresentativeJobCheckActive: false,
        serviceRepresentativeJobCheckOperator: "EQUALS",
        minimumMonthsWithCompanyCheckActive: false,
        customCheckCodeActive: false,
        isActive: true,
        stopOnMatch: true,
        notes: ""
      });
      this._markDirty();
      this._markRuleSetDirty();
    },

    onDeleteRule: function() {
      const oContext = this._selectedRuleContext();
      if (!oContext) {
        MessageToast.show(this._getText("selectRuleFirst"));
        return;
      }
      MessageBox.confirm(this._getText("deleteRuleConfirm"), {
        title: this._getText("deleteRuleTitle"),
        actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
        emphasizedAction: MessageBox.Action.DELETE,
        onClose: async function(sAction) {
          if (sAction !== MessageBox.Action.DELETE) {
            return;
          }
          try {
            await oContext.delete(UPDATE_GROUP);
            this._markDirty();
            this._markRuleSetDirty();
          } catch (oError) {
            MessageBox.error(oError.message || "Rule could not be deleted.");
          }
        }.bind(this)
      });
    },

    _moveRule: async function(sDirection) {
      const oContext = this._selectedRuleContext();
      if (!oContext) {
        MessageToast.show(this._getText("selectRuleFirst"));
        return;
      }
      try {
        await this._flushRuleWorkingChanges();
        const oOperation = this._getAdminModel().bindContext("/movePriorityRule(...)");
        oOperation.setParameter("ruleId", oContext.getProperty("ID"));
        oOperation.setParameter("direction", sDirection);
        await oOperation.execute();
        const oResult = oOperation.getBoundContext().getObject();
        MessageToast.show(oResult.message || "Rule reordered.");
        this.byId("rulesTable").getBinding("items").refresh();
        this._markRuleSetDirty();
      } catch (oError) {
        MessageBox.error(this._messageFromError(oError));
      }
    },

    onMoveRuleUp: function() {
      return this._moveRule("UP");
    },

    onMoveRuleDown: function() {
      return this._moveRule("DOWN");
    },

    _readFileAsText: function(oFile) {
      if (oFile && typeof oFile.text === "function") {
        return oFile.text();
      }
      return new Promise(function(resolve, reject) {
        const oReader = new FileReader();
        oReader.onload = function() { resolve(String(oReader.result || "")); };
        oReader.onerror = function() { reject(oReader.error || new Error("The CSV file could not be read.")); };
        oReader.readAsText(oFile, "UTF-8");
      });
    },

    _downloadTextFile: function(sFileName, sContent, sMimeType) {
      const oBlob = new Blob([sContent], { type: sMimeType || "text/plain;charset=utf-8" });
      const sUrl = URL.createObjectURL(oBlob);
      const oLink = document.createElement("a");
      oLink.href = sUrl;
      oLink.download = sFileName;
      oLink.style.display = "none";
      document.body.appendChild(oLink);
      oLink.click();
      document.body.removeChild(oLink);
      window.setTimeout(function() { URL.revokeObjectURL(sUrl); }, 0);
    },

    onExportRules: async function() {
      const oPage = this.byId("adminPage");
      oPage.setBusy(true);
      try {
        await this._flushRuleWorkingChanges();
        const oOperation = this._getAdminModel().bindContext("/exportPriorityRules(...)");
        oOperation.setParameter("scenario", this._currentScenario);
        await oOperation.execute();
        const oResult = oOperation.getBoundContext().getObject();
        this._downloadTextFile(
          oResult.fileName || `BidConnect_${this._currentScenario}_Priority_Rules.csv`,
          oResult.csvContent || "",
          "text/csv;charset=utf-8"
        );
        MessageToast.show(`${oResult.rowCount || 0} rule row(s) exported.`);
      } catch (oError) {
        MessageBox.error(this._messageFromError(oError));
      } finally {
        oPage.setBusy(false);
      }
    },

    _chooseImportMode: function(iRowCount) {
      return new Promise(function(resolve) {
        MessageBox.warning(
          `The file contains ${iRowCount} rule row(s) for ${this._currentScenario}. Choose whether to replace the complete scenario or merge the uploaded rows with existing rules. The import is validated and applied to the working configuration. Commit the complete Rule Set after review to create the governed archive checkpoint.`,
          {
            title: "Import Priority Rules",
            actions: ["Replace Scenario", "Merge Rows", MessageBox.Action.CANCEL],
            emphasizedAction: "Replace Scenario",
            onClose: function(sAction) {
              if (sAction === "Replace Scenario") return resolve("REPLACE");
              if (sAction === "Merge Rows") return resolve("MERGE");
              resolve("");
            }
          }
        );
      }.bind(this));
    },

    onImportRules: async function(oEvent) {
      const oUploader = oEvent.getSource();
      const aFiles = oEvent.getParameter("files") || [];
      const oFile = aFiles[0];
      const clearUploader = function() {
        if (oUploader.clear) oUploader.clear();
        else if (oUploader.setValue) oUploader.setValue("");
      };
      if (!oFile) {
        clearUploader();
        return;
      }
      if (oFile.size > 2 * 1024 * 1024) {
        MessageBox.error(this._getText("ruleCsvSizeLimit"));
        clearUploader();
        return;
      }

      const oPage = this.byId("adminPage");
      oPage.setBusy(true);
      try {
        const sCsvContent = await this._readFileAsText(oFile);
        const iDataRows = Math.max(0, String(sCsvContent || "").split(/\r?\n/).filter(Boolean).length - 1);
        const sMode = await this._chooseImportMode(iDataRows);
        if (!sMode) return;

        await this._flushRuleWorkingChanges();
        const oOperation = this._getAdminModel().bindContext("/importPriorityRules(...)");
        oOperation.setParameter("scenario", this._currentScenario);
        oOperation.setParameter("csvContent", sCsvContent);
        oOperation.setParameter("mode", sMode);
        await oOperation.execute();
        const oResult = oOperation.getBoundContext().getObject();
        this.byId("rulesTable").removeSelections(true);
        this._refreshConfigurationBindings();
        MessageBox.success(
          `${oResult.message}\nCreated: ${oResult.createdCount}\nUpdated: ${oResult.updatedCount}\nDeleted: ${oResult.deletedCount}`,
          {
            title: "Priority Rules Imported"
          }
        );
        this._markRuleSetDirty();
      } catch (oError) {
        MessageBox.error(this._messageFromError(oError));
      } finally {
        clearUploader();
        oPage.setBusy(false);
      }
    },

    onValidateRules: async function() {
      try {
        await this._flushRuleWorkingChanges();
        const oOperation = this._getAdminModel().bindContext("/validatePriorityConfiguration(...)");
        oOperation.setParameter("scenario", this._currentScenario);
        await oOperation.execute();
        const oResult = oOperation.getBoundContext().getObject();
        const sDetails = [
          oResult.message,
          oResult.errors ? `\nErrors:\n${oResult.errors}` : "",
          oResult.warnings ? `\nWarnings:\n${oResult.warnings}` : ""
        ].join("");
        if (oResult.valid) {
          MessageBox.success(sDetails, { title: "Configuration Validation" });
        } else {
          MessageBox.error(sDetails, { title: "Configuration Validation" });
        }
      } catch (oError) {
        MessageBox.error(this._messageFromError(oError));
      }
    },

    onSave: async function() {
      if (this._activeTabKey === "rules") {
        return this._commitCurrentRuleSet();
      }
      const oModel = this._getAdminModel();
      try {
        if (this._activeTabKey === "emails" && !this._validateEmailVariationDrafts()) return;
        if (this._hasPendingChanges()) {
          await oModel.submitBatch(UPDATE_GROUP);
          if (oModel.hasPendingChanges(UPDATE_GROUP)) {
            throw new Error("One or more changes were rejected. Review field messages and try again.");
          }
          this._refreshConfigurationBindings();
          this._ensureEmailReferenceDataLoaded(true);
          MessageToast.show(this._getText("configurationSaved"));
        } else {
          MessageToast.show(this._getText("noFieldChanges"));
        }
        this._setEditMode(false);
      } catch (oError) {
        this._syncShellDirty();
        MessageBox.error(this._messageFromError(oError));
      }
    },

    onReset: function() {
      if (!this._hasPendingChanges()) {
        MessageToast.show(this._getText("noPendingChanges"));
        return;
      }
      MessageBox.confirm(this._getText("discardUnsavedChangesConfirm"), {
        title: this._getText("resetChangesTitle"),
        emphasizedAction: MessageBox.Action.CANCEL,
        onClose: function(sAction) {
          if (sAction === MessageBox.Action.OK) {
            this._getAdminModel().resetChanges(UPDATE_GROUP);
            this._clearDirty();
            this._refreshConfigurationBindings();
          }
        }.bind(this)
      });
    },

    _refreshConfigurationBindings: function() {
      const oRuleSetBinding = this.byId("ruleSetForm").getElementBinding();
      if (oRuleSetBinding) oRuleSetBinding.refresh();
      [
        "rulesTable", "headquarterTable", "lopTable", "serviceRepTable",
        "vacancyReasonsTable", "sitesTable", "headquartersTable", "bidCodesTable", "bidUnitsTable", "unionsTable", "jobCodesTable", "picklistValuesTable",
        "sourceActionsTable", "sourceActionReasonsTable", "sourceNextActionsTable", "sourceAwardDispositionsTable", "sourceNextAwardDispositionsTable",
        "testEmployeesTable", "testPositionsTable", "testRequisitionsTable", "testPostingsTable", "testPostingLinksTable", "testBidsTable",
        "emailMainConfigTable", "emailRecipientsTable", "emailTextBlocksTable", "emailLogsTable"
      ].forEach(function(sId) {
        const oControl = this.byId(sId);
        const oBinding = oControl && (oControl.getBinding("rows") || oControl.getBinding("items"));
        if (oBinding) oBinding.refresh();
      }.bind(this));
      setTimeout(this._applyConfigSearchAndSort.bind(this), 0);
      setTimeout(this._applyPicklistSearchAndSort.bind(this), 0);
      setTimeout(this._applyTestDataSearchAndSort.bind(this), 0);
      setTimeout(this._applyBidActionSearchAndSort.bind(this), 0);
      this._loadEmailActionMappings();
      setTimeout(this._applyEmailConfigSearchAndSort.bind(this), 0);
    },

    _createReferenceRow: function(sTableId, oPayload) {
      const oBinding = this.byId(sTableId).getBinding("items");
      oBinding.create(oPayload);
      this._markDirty();
    },

    _deleteReferenceRow: function(sTableId, sLabel) {
      const oTable = this.byId(sTableId);
      const oItem = oTable.getSelectedItem();
      if (!oItem) {
        MessageToast.show(`Select a ${sLabel} row first.`);
        return;
      }
      const oContext = oItem.getBindingContext();
      MessageBox.confirm(`Delete the selected ${sLabel} row?`, {
        title: `Delete ${sLabel}`,
        onClose: async function(sAction) {
          if (sAction !== MessageBox.Action.OK) return;
          try {
            await oContext.delete(UPDATE_GROUP);
            this._markDirty();
          } catch (oError) {
            MessageBox.error(this._messageFromError(oError));
          }
        }.bind(this)
      });
    },

    onAddHeadquarterRight: function() {
      this._createReferenceRow("headquarterTable", {
        jobCode_code: "",
        laborAgreementDept: "",
        headquarter_code: "",
        personnelSubArea: "*",
        beginDate: new Date().toISOString().slice(0, 10),
        endDate: "9999-12-31",
        bidRightsCode: null,
        isActive: true,
        sourceOperatorId: "ADMIN",
        sourceLastUpdatedAt: new Date().toISOString(),
        notes: ""
      });
    },

    onDeleteHeadquarterRight: function() {
      this._deleteReferenceRow("headquarterTable", "Headquarter Bid Rights");
    },

    onAddLop: function() {
      this._createReferenceRow("lopTable", {
        beginDate: new Date().toISOString().slice(0, 10),
        endDate: "9999-12-31",
        jobCode_code: "",
        relatedJobCode_code: "",
        union_code: "",
        direction: "SAME_OR_HIGHER",
        monthsWithCompany: 0,
        payScale: "",
        bidPriorityOverride: null,
        mainLopIndicator: "",
        isActive: true,
        referenceNote: "",
        sourceOperatorId: "ADMIN",
        sourceLastUpdatedAt: new Date().toISOString()
      });
    },

    onDeleteLop: function() {
      this._deleteReferenceRow("lopTable", "LOP");
    },

    onAddServiceRep: function() {
      this._createReferenceRow("serviceRepTable", {
        jobCode_code: "",
        beginDate: new Date().toISOString().slice(0, 10),
        endDate: "9999-12-31",
        isActive: true,
        notes: ""
      });
    },

    onDeleteServiceRep: function() {
      this._deleteReferenceRow("serviceRepTable", "Service Representative Job");
    },

    _getConfigTableDefinition: function() {
      return CONFIG_TABLE_DEFINITIONS[this._getUiModel().getProperty("/configTableKey")];
    },

    _applyConfigSearchAndSort: function() {
      const oDefinition = this._getConfigTableDefinition();
      const oTable = oDefinition && this.byId(oDefinition.tableId);
      const oBinding = oTable && oTable.getBinding("items");
      if (!oBinding) return false;

      const sSearch = String(this._getUiModel().getProperty("/configSearch") || "").trim();
      if (sSearch) {
        const aSearchFilters = oDefinition.searchFields.map(function(sField) {
          return new Filter(sField, oDefinition.searchExact ? FilterOperator.EQ : FilterOperator.Contains, sSearch);
        });
        oBinding.filter([new Filter({ filters: aSearchFilters, and: false })], FilterType.Application);
      } else {
        oBinding.filter([], FilterType.Application);
      }

      const sSortField = this._getUiModel().getProperty("/configSortField") || oDefinition.sortOptions[0].key;
      const bDescending = Boolean(this._getUiModel().getProperty("/configSortDescending"));
      oBinding.sort([new Sorter(sSortField, bDescending)]);
      return true;
    },

    onConfigSearch: function(oEvent) {
      this._getUiModel().setProperty("/configSearch", oEvent.getParameter("newValue") || "");
      this._applyConfigSearchAndSort();
    },

    onConfigSortChange: function(oEvent) {
      this._getUiModel().setProperty("/configSortField", oEvent.getSource().getSelectedKey());
      this._applyConfigSearchAndSort();
    },

    onConfigSortDirection: function() {
      const oUiModel = this._getUiModel();
      oUiModel.setProperty("/configSortDescending", !oUiModel.getProperty("/configSortDescending"));
      this._applyConfigSearchAndSort();
    },

    onConfigTableChange: function(oEvent) {
      const sKey = oEvent.getSource().getSelectedKey();
      const oDefinition = CONFIG_TABLE_DEFINITIONS[sKey];
      const oUiModel = this._getUiModel();
      oUiModel.setProperty("/configTableKey", sKey);
      oUiModel.setProperty("/configSearch", "");
      oUiModel.setProperty("/configSortOptions", oDefinition.sortOptions);
      oUiModel.setProperty("/configSortField", oDefinition.sortOptions[0].key);
      oUiModel.setProperty("/configSortDescending", false);
      setTimeout(this._applyConfigSearchAndSort.bind(this), 0);
      setTimeout(this._applyPicklistSearchAndSort.bind(this), 0);
      setTimeout(this._applyTestDataSearchAndSort.bind(this), 0);
    },

    _getPicklistDefinition: function() {
      return PICKLIST_DEFINITIONS[this._getUiModel().getProperty("/picklistTableKey")];
    },

    _applyPicklistSearchAndSort: function() {
      const oDefinition = this._getPicklistDefinition();
      const oTable = oDefinition && this.byId(oDefinition.tableId);
      const oBinding = oTable && oTable.getBinding("items");
      if (!oBinding) return false;
      const sSearch = String(this._getUiModel().getProperty("/picklistSearch") || "").trim();
      const aFilters = [];
      if (sSearch) {
        (oDefinition.searchFields || []).forEach(function(sField) {
          aFilters.push(new Filter(sField, FilterOperator.Contains, sSearch));
        });
        if (/^-?\d+$/.test(sSearch)) {
          (oDefinition.numericSearchFields || []).forEach(function(sField) {
            aFilters.push(new Filter(sField, FilterOperator.EQ, Number(sSearch)));
          });
        }
      }
      const aApplicationFilters = [];
      if (oDefinition.tableNameFilter) {
        aApplicationFilters.push(new Filter("tableName", FilterOperator.EQ, oDefinition.tableNameFilter));
      }
      if (aFilters.length) {
        aApplicationFilters.push(new Filter({ filters: aFilters, and: false }));
      }
      oBinding.filter(aApplicationFilters, FilterType.Application);
      const sSortField = this._getUiModel().getProperty("/picklistSortField") || oDefinition.sortOptions[0].key;
      const bDescending = Boolean(this._getUiModel().getProperty("/picklistSortDescending"));
      oBinding.sort([new Sorter(sSortField, bDescending)]);
      return true;
    },

    onPicklistSearch: function(oEvent) {
      this._getUiModel().setProperty("/picklistSearch", oEvent.getParameter("newValue") || "");
      this._applyPicklistSearchAndSort();
    },

    onPicklistSortChange: function(oEvent) {
      this._getUiModel().setProperty("/picklistSortField", oEvent.getSource().getSelectedKey());
      this._applyPicklistSearchAndSort();
    },

    onPicklistSortDirection: function() {
      const oUiModel = this._getUiModel();
      oUiModel.setProperty("/picklistSortDescending", !oUiModel.getProperty("/picklistSortDescending"));
      this._applyPicklistSearchAndSort();
    },

    onPicklistTableChange: function(oEvent) {
      const sKey = oEvent.getSource().getSelectedKey();
      const oDefinition = PICKLIST_DEFINITIONS[sKey];
      const oUiModel = this._getUiModel();
      oUiModel.setProperty("/picklistTableKey", sKey);
      oUiModel.setProperty("/picklistSearch", "");
      oUiModel.setProperty("/picklistSortOptions", oDefinition.sortOptions);
      oUiModel.setProperty("/picklistSortField", oDefinition.sortOptions[0].key);
      oUiModel.setProperty("/picklistSortDescending", false);
      setTimeout(this._applyPicklistSearchAndSort.bind(this), 0);
    },

    _getBidActionDefinition: function() {
      return BID_ACTION_DEFINITIONS[this._getUiModel().getProperty("/bidActionTableKey")];
    },

    _applyBidActionSearchAndSort: function() {
      const oDefinition = this._getBidActionDefinition();
      const oTable = oDefinition && this.byId(oDefinition.tableId);
      const oBinding = oTable && oTable.getBinding("items");
      if (!oBinding) return false;
      const sSearch = String(this._getUiModel().getProperty("/bidActionSearch") || "").trim();
      const aFilters = [];
      if (sSearch) {
        (oDefinition.searchFields || []).forEach(function(sField) {
          aFilters.push(new Filter(sField, FilterOperator.Contains, sSearch));
        });
        if (/^-?\d+$/.test(sSearch)) {
          (oDefinition.numericSearchFields || []).forEach(function(sField) {
            aFilters.push(new Filter(sField, FilterOperator.EQ, Number(sSearch)));
          });
        }
      }
      oBinding.filter(aFilters.length ? [new Filter({ filters: aFilters, and: false })] : [], FilterType.Application);
      const sSortField = this._getUiModel().getProperty("/bidActionSortField") || oDefinition.sortOptions[0].key;
      const bDescending = Boolean(this._getUiModel().getProperty("/bidActionSortDescending"));
      oBinding.sort([new Sorter(sSortField, bDescending)]);
      return true;
    },

    onBidActionSearch: function(oEvent) {
      this._getUiModel().setProperty("/bidActionSearch", oEvent.getParameter("newValue") || "");
      this._applyBidActionSearchAndSort();
    },

    onBidActionSortChange: function(oEvent) {
      this._getUiModel().setProperty("/bidActionSortField", oEvent.getSource().getSelectedKey());
      this._applyBidActionSearchAndSort();
    },

    onBidActionSortDirection: function() {
      const oUiModel = this._getUiModel();
      oUiModel.setProperty("/bidActionSortDescending", !oUiModel.getProperty("/bidActionSortDescending"));
      this._applyBidActionSearchAndSort();
    },

    onBidActionTableChange: function(oEvent) {
      const sKey = oEvent.getSource().getSelectedKey();
      const oDefinition = BID_ACTION_DEFINITIONS[sKey];
      const oUiModel = this._getUiModel();
      oUiModel.setProperty("/bidActionTableKey", sKey);
      oUiModel.setProperty("/bidActionSearch", "");
      oUiModel.setProperty("/bidActionSortOptions", oDefinition.sortOptions);
      oUiModel.setProperty("/bidActionSortField", oDefinition.sortOptions[0].key);
      oUiModel.setProperty("/bidActionSortDescending", false);
      setTimeout(this._applyBidActionSearchAndSort.bind(this), 0);
    },

    onAddConfigRow: function() {
      const sKey = this._getUiModel().getProperty("/configTableKey");
      if (sKey === "HEADQUARTER_BID_RIGHTS") return this.onAddHeadquarterRight();
      if (sKey === "JOB_LOPS") return this.onAddLop();
      if (sKey === "SERVICE_REP_JOBS") return this.onAddServiceRep();
    },

    onDeleteConfigRow: function() {
      const sKey = this._getUiModel().getProperty("/configTableKey");
      if (sKey === "HEADQUARTER_BID_RIGHTS") return this.onDeleteHeadquarterRight();
      if (sKey === "JOB_LOPS") return this.onDeleteLop();
      if (sKey === "SERVICE_REP_JOBS") return this.onDeleteServiceRep();
    },

    _emptyNewBidCode: function() {
      return {
        StartDt: new Date().toISOString().slice(0, 10),
        EndDt: "9999-12-31",
        ShortDesc: "",
        LongDesc: "",
        JobId: null,
        BidGrpCd: "",
        HdqtrsCd: null,
        ContractDeptId: null,
        FullPartTimeCd: "",
        WorkSchedGrpJB: "",
        ShiftCd: "",
        JobVacMsg: ""
      };
    },

    onOpenNewBidCodeDialog: function() {
      if (!this._isEditMode()) {
        MessageToast.show(this._getText("selectEditBeforeBidCode"));
        return;
      }
      this.getView().getModel("newBidCode").setData(this._emptyNewBidCode());
      this.byId("newBidCodeDialog").open();
    },

    onCancelNewBidCode: function() {
      this.byId("newBidCodeDialog").close();
      this.getView().getModel("newBidCode").setData(this._emptyNewBidCode());
    },

    onCreateBidCode: async function() {
      const oData = this.getView().getModel("newBidCode").getData() || {};
      const sShortDescription = String(oData.ShortDesc || "").trim();
      if (!sShortDescription) {
        MessageBox.error(this._getText("shortDescRequired"));
        return;
      }
      if (sShortDescription.length > 16) {
        MessageBox.error(this._getText("shortDescMaxLength"));
        return;
      }
      if (oData.StartDt && oData.EndDt && oData.StartDt > oData.EndDt) {
        MessageBox.error(this._getText("startDateAfterEndDate"));
        return;
      }

      const oDialog = this.byId("newBidCodeDialog");
      oDialog.setBusy(true);
      try {
        const oOperation = this._getAdminModel().bindContext("/createBidCode(...)");
        const aIntegerFields = ["JobId", "HdqtrsCd", "ContractDeptId"];
        [
          "StartDt", "EndDt", "ShortDesc", "LongDesc", "JobId", "BidGrpCd",
          "HdqtrsCd", "ContractDeptId", "FullPartTimeCd", "WorkSchedGrpJB", "ShiftCd", "JobVacMsg"
        ].forEach(function(sField) {
          var vValue = oData[sField];
          if (vValue === "" || vValue === undefined) vValue = null;
          if (vValue !== null && aIntegerFields.indexOf(sField) !== -1) vValue = Number(vValue);
          oOperation.setParameter(sField, vValue);
        });
        await oOperation.execute();
        const oCreated = oOperation.getBoundContext() && oOperation.getBoundContext().getObject();
        oDialog.close();
        this.getView().getModel("newBidCode").setData(this._emptyNewBidCode());
        const oTable = this.byId("bidCodesTable");
        const oBinding = oTable && oTable.getBinding("items");
        if (oBinding) oBinding.refresh();
        const sCreatedBidCodeId = oCreated && oCreated.BidCodeId !== null && oCreated.BidCodeId !== undefined
          ? String(oCreated.BidCodeId)
          : "";
        // Keep the generated record in view using the model-bound search state.
        this._getUiModel().setProperty("/picklistSearch", sCreatedBidCodeId);
        this._getUiModel().setProperty("/picklistSortField", "BidCodeId");
        this._getUiModel().setProperty("/picklistSortDescending", true);
        setTimeout(this._applyPicklistSearchAndSort.bind(this), 0);
        MessageToast.show("Bid Code " + sCreatedBidCodeId + " created successfully.");
      } catch (oError) {
        MessageBox.error("Bid Code could not be created: " + (oError.message || oError));
      } finally {
        oDialog.setBusy(false);
      }
    },

    _picklistDefinition: function() {
      const sKey = this._getUiModel().getProperty("/picklistTableKey");
      const mDefinitions = {
        VACANCY_REASONS: { tableId: "vacancyReasonsTable", label: "Vacancy Reason", payload: { code: "", description: "" } },
        SITES: { tableId: "sitesTable", label: "Location", payload: { code: "", description: "" } },
        HEADQUARTERS: { tableId: "headquartersTable", label: "Headquarters", payload: { code: "", description: "" } },
        BID_CODES: { tableId: "bidCodesTable", label: "Bid Code", payload: { ID: Math.floor(Date.now() / 1000), BidCodeId: 0, StartDt: new Date().toISOString().slice(0, 10), EndDt: "9999-12-31", ShortDesc: "", LongDesc: "", JobId: null, BidGrpCd: "", HdqtrsCd: null, ContractDeptId: null, FullPartTimeCd: "", WorkSchedGrpJB: "", ShiftCd: "", JobVacMsg: "", LstUpdOprID: "BIDCONNECT", LstUpdDt: new Date().toISOString() } },
        HOW_FILLED: { tableId: "howFilledTable", label: "How Filled", payload: { ID: Math.floor(Date.now() / 1000), HowFilledCd: 0, HowFilledDesc: "", LstUpdOprId: "BIDCONNECT" } },
        CONTRACT_SECTIONS: { tableId: "contractSectionsTable", label: "Contract Section", payload: { ID: Math.floor(Date.now() / 1000), PrsnlSubArea: null, ContractSectionCd: "", ObsoleteCd: "", HowFilledCd: null, LstUpdOprId: "BIDCONNECT" } },
        BID_UNITS: { tableId: "bidUnitsTable", label: "Bid Unit", payload: { code: "", description: "" } },
        UNIONS: { tableId: "unionsTable", label: "Union", payload: { code: "", description: "" } },
        JOB_CODES: { tableId: "jobCodesTable", label: "Job Code", payload: { code: "", description: "" } },
        PICKLIST_VALUES: { tableId: "picklistValuesTable", label: "Generic Picklist Value", payload: { tableName: "", sourceSystem: "BidConnect", code: "", description: "", parentCode: "", richText: "", isActive: true } },
        BIDDER_INSTRUCTIONS: { tableId: "picklistValuesTable", label: "Bidder Instruction", payload: { tableName: "BIDDER_INSTRUCTIONS", sourceSystem: "BidConnect", code: "", description: "", parentCode: "", richText: "<p></p>", isActive: true } },
        AWARD_EVENTS: { tableId: "picklistValuesTable", label: "Award Event", payload: { tableName: "AWARD_EVENT", sourceSystem: "BidConnect", code: "", description: "", parentCode: "", richText: "", isActive: true } },
        AWARD_EVENT_REASONS: { tableId: "picklistValuesTable", label: "Award Event Reason", payload: { tableName: "AWARD_EVENT_REASON", sourceSystem: "BidConnect", code: "", description: "", parentCode: "", richText: "", isActive: true } }
      };
      return mDefinitions[sKey];
    },

    onAddPicklistRow: function() {
      if (this._getUiModel().getProperty("/picklistTableKey") === "BID_CODES") {
        return this.onOpenNewBidCodeDialog();
      }
      const oDefinition = this._picklistDefinition();
      if (oDefinition) this._createReferenceRow(oDefinition.tableId, oDefinition.payload);
    },

    onDeletePicklistRow: function() {
      const oDefinition = this._picklistDefinition();
      if (oDefinition) this._deleteReferenceRow(oDefinition.tableId, oDefinition.label);
    },

    _bidActionDefinition: function() {
      const sKey = this._getUiModel().getProperty("/bidActionTableKey");
      const mDefinitions = {
        SOURCE_ACTIONS: { tableId: "sourceActionsTable", label: "Source Action", payload: { ID: Math.floor(Date.now() / 1000), ActionType: 0, ActionDesc: "", LstUpdOprID: "BIDCONNECT", LstUpdDt: new Date().toISOString() } },
        SOURCE_ACTION_REASONS: { tableId: "sourceActionReasonsTable", label: "Source Action Reason", payload: { ID: Math.floor(Date.now() / 1000), ActionType: 0, ActionRsn: "", ActionRsnDesc: "", DisplayOrder: 0, AwardDispStat: null, LstUpdOprID: "BIDCONNECT", LstUpdDt: new Date().toISOString(), CommentRequired: "" } },
        SOURCE_NEXT_ACTIONS: { tableId: "sourceNextActionsTable", label: "Next Available Action", payload: { ID: Math.floor(Date.now() / 1000), ActionType: "", ActionRsn: "", DisplayOrder: 0, ActionType_Next: 0, ActionRsn_Next: "", LstUpdOprID: "BIDCONNECT", LstUpdDt: new Date().toISOString() } },
        SOURCE_REQUISITION_STATUSES: { tableId: "sourceRequisitionStatusesTable", label: "Requisition Status", payload: { ReqStat: 0, ReqStatDesc: "" } },
        SOURCE_REQUISITION_STATUS_REASONS: { tableId: "sourceRequisitionStatusReasonsTable", label: "Requisition Status Reason", payload: { ReqStat: 0, ReqStatReas: "", ReqStatReasDesc: "" } },
        SOURCE_AWARD_DISPOSITIONS: { tableId: "sourceAwardDispositionsTable", label: "Award Disposition", payload: { ID: Math.floor(Date.now() / 1000), AwardDispStat: 0, AwardDispStatDesc: "", ReqStat: 0, ReqStatReas: "", DeriveStartDtInd: "", SetURADtInd: "", HowFilledCd: "", Selectable: "", LstUpdOprId: "BIDCONNECT" } },
        SOURCE_NEXT_AWARD_DISPOSITIONS: { tableId: "sourceNextAwardDispositionsTable", label: "Next Available Award Disposition", payload: { ID: Math.floor(Date.now() / 1000), CurrentStatus: 0, NextStatus: 0, Selectable: "", LstUpdOprId: "BIDCONNECT" } }
      };
      return mDefinitions[sKey];
    },

    onAddBidActionRow: function() {
      const oDefinition = this._bidActionDefinition();
      if (oDefinition) this._createReferenceRow(oDefinition.tableId, oDefinition.payload);
    },

    onDeleteBidActionRow: function() {
      const oDefinition = this._bidActionDefinition();
      if (oDefinition) this._deleteReferenceRow(oDefinition.tableId, oDefinition.label);
    },

    _getTestDataDefinition: function() {
      return TEST_DATA_DEFINITIONS[this._getUiModel().getProperty("/testDataTableKey")];
    },

    _applyTestDataSearchAndSort: function() {
      const oDefinition = this._getTestDataDefinition();
      const oTable = oDefinition && this.byId(oDefinition.tableId);
      const oBinding = oTable && oTable.getBinding("items");
      if (!oBinding) return false;
      const sSearch = String(this._getUiModel().getProperty("/testDataSearch") || "").trim();
      if (sSearch) {
        oBinding.filter([new Filter({ filters: oDefinition.searchFields.map(function(sField) {
          return new Filter(sField, oDefinition.searchExact ? FilterOperator.EQ : FilterOperator.Contains, sSearch);
        }), and: false })], FilterType.Application);
      } else {
        oBinding.filter([], FilterType.Application);
      }
      const sSortField = this._getUiModel().getProperty("/testDataSortField") || oDefinition.sortOptions[0].key;
      oBinding.sort([new Sorter(sSortField, Boolean(this._getUiModel().getProperty("/testDataSortDescending")))]);
      return true;
    },

    onTestDataSearch: function(oEvent) {
      this._getUiModel().setProperty("/testDataSearch", oEvent.getParameter("newValue") || "");
      this._applyTestDataSearchAndSort();
    },

    onTestDataSortChange: function(oEvent) {
      this._getUiModel().setProperty("/testDataSortField", oEvent.getSource().getSelectedKey());
      this._applyTestDataSearchAndSort();
    },

    onTestDataSortDirection: function() {
      const oUiModel = this._getUiModel();
      oUiModel.setProperty("/testDataSortDescending", !oUiModel.getProperty("/testDataSortDescending"));
      this._applyTestDataSearchAndSort();
    },

    onTestDataTableChange: function(oEvent) {
      const sKey = oEvent.getSource().getSelectedKey();
      const oDefinition = TEST_DATA_DEFINITIONS[sKey];
      const oUiModel = this._getUiModel();
      oUiModel.setProperty("/testDataTableKey", sKey);
      oUiModel.setProperty("/testDataSearch", "");
      oUiModel.setProperty("/testDataSortOptions", oDefinition.sortOptions);
      oUiModel.setProperty("/testDataSortField", oDefinition.sortOptions[0].key);
      oUiModel.setProperty("/testDataSortDescending", false);
      setTimeout(this._applyTestDataSearchAndSort.bind(this), 0);
    },

    _testDataDefinition: function() {
      const sKey = this._getUiModel().getProperty("/testDataTableKey");
      const sStamp = Date.now().toString().slice(-8);
      const sNow = new Date().toISOString();
      const sToday = sNow.slice(0, 10);
      const mDefinitions = {
        TEST_EMPLOYEES: { tableId:"testEmployeesTable", label:"Employee", payload:{ employeeId:`TST_EMP_${sStamp}`, legalFirstName:"Test", legalLastName:"Employee", employeeStatus:"Active", employmentType:"FullTime", employeeClass:"Hourly", company:"EnergyCorp", location_code:"LOC_001", headquarter_code:"HQ_01", currentJobCode_code:"JC_ANALYST", laborAgreementDept:"Dept_Grid", personnelArea:"2000", personnelSubArea:"8000", promoDemoArea:"Area_West", adjustedServiceDate:"2020-01-01", union_code:"UN_LOCAL1240", bidUnit_code:"BU_01", isDeleted:false } },
        TEST_POSITIONS: { tableId:"testPositionsTable", label:"Position", payload:{ positionId:`TST_POS_${sStamp}`, positionTitle:"Test Position", status:"Active", effectiveStartDate:sToday, targetFillDate:sToday, jobCode_code:"JC_ANALYST", company:"EnergyCorp", location_code:"LOC_001", headquarter_code:"HQ_01", promoDemoArea:"Area_West", manager_employeeId:"EMP04", union_code:"UN_LOCAL1240", workSchedule:"5x8 Shift A", regularTemporary:"Regular", fullTimePartTime:"FullTime", isDeleted:false } },
        TEST_REQUISITIONS: { tableId:"testRequisitionsTable", label:"Requisition", payload:{ requisitionId:`TST_REQ_${sStamp}`, status:"Draft", approvalStatus:"Draft", reason:"VAC_BACKFILL", reasonForVacancy_code:"VAC_BACKFILL", hiringLeader_employeeId:"EMP04", staffingConsultant_employeeId:"EMP04", workSchedule:"5x8 Shift A", isDeleted:false } },
        TEST_POSTINGS: { tableId:"testPostingsTable", label:"Posting", payload:{ postingId:`TST_POST_${sStamp}`, status:"Pending", beginDate:sToday, endDate:sToday, postingOpenDateTime:sNow, postingCloseDateTime:sNow, statusDate:sNow, laborAgreementDept:"Dept_Grid", isDeleted:false } },
        TEST_POSTING_REQUISITIONS: { tableId:"testPostingLinksTable", label:"Posting-Requisition Link", payload:{ posting_ID:"", requisition_ID:"", isPrimary:false, isDeleted:false } },
        TEST_BIDS: { tableId:"testBidsTable", label:"Bid", payload:{ bidEventId:`TST_BID_${sStamp}`, posting_ID:"", position_positionId:"", employee_employeeId:"", submissionDateTime:sNow, disposition:"Submitted", aRights:false, priorityStatus:"Pending", bidSequence:1, isDeleted:false } }
      };
      return mDefinitions[sKey];
    },

    onAddTestDataRow: function() {
      const oDefinition = this._testDataDefinition();
      if (oDefinition) this._createReferenceRow(oDefinition.tableId, oDefinition.payload);
    },

    onDeleteTestDataRow: function() {
      const oDefinition = this._testDataDefinition();
      if (!oDefinition) return;
      const oTable = this.byId(oDefinition.tableId);
      const aItems = oTable.getSelectedItems();
      if (!aItems.length) {
        MessageToast.show(`Select one or more ${oDefinition.label} rows first.`);
        return;
      }
      MessageBox.confirm(`Delete ${aItems.length} selected ${oDefinition.label} row(s)?`, {
        title: `Delete ${oDefinition.label} Rows`,
        onClose: async function(sAction) {
          if (sAction !== MessageBox.Action.OK) return;
          try {
            await Promise.all(aItems.map(function(oItem) {
              return oItem.getBindingContext().delete(UPDATE_GROUP);
            }));
            this._markDirty();
          } catch (oError) {
            MessageBox.error(this._messageFromError(oError));
          }
        }.bind(this)
      });
    },

    _copyBusinessKey: function(sValue, iMaxLength, iIndex) {
      const sBase = String(sValue || "COPY").trim().replace(/_COPY_[0-9]+$/i, "");
      const sSuffix = `_COPY_${String(Date.now()).slice(-6)}${iIndex || 0}`;
      return (sBase.slice(0, Math.max(1, iMaxLength - sSuffix.length)) + sSuffix).slice(0, iMaxLength);
    },

    _duplicateTestDataPayload: function(sKey, oSource, iIndex) {
      const oPayload = {};
      const aExcluded = new Set([
        "ID", "createdAt", "createdBy", "modifiedAt", "modifiedBy",
        "resume", "actions", "award", "awardAllocations", "positions",
        "flexibleLocations", "postingLinks", "requisitionLinks", "bids"
      ]);
      Object.keys(oSource || {}).forEach(function(sField) {
        const vValue = oSource[sField];
        if (aExcluded.has(sField) || sField.startsWith("@") || sField.startsWith("#")) return;
        if (vValue !== null && typeof vValue === "object") return;
        oPayload[sField] = vValue;
      });

      if (sKey === "TEST_EMPLOYEES") {
        oPayload.employeeId = this._copyBusinessKey(oSource.employeeId, 20, iIndex);
      } else if (sKey === "TEST_POSITIONS") {
        oPayload.positionId = this._copyBusinessKey(oSource.positionId, 40, iIndex);
      } else if (sKey === "TEST_REQUISITIONS") {
        oPayload.requisitionId = this._copyBusinessKey(oSource.requisitionId, 30, iIndex);
        oPayload.status = "Draft";
        oPayload.approvalStatus = "Draft";
        oPayload.primaryPosition_positionId = null;
        oPayload.approvedBy_employeeId = null;
        oPayload.submittedAt = null;
        oPayload.approvedAt = null;
        oPayload.rejectedAt = null;
        oPayload.approvalComments = null;
      } else if (sKey === "TEST_POSTINGS") {
        oPayload.postingId = this._copyBusinessKey(oSource.postingId, 30, iIndex);
        oPayload.status = "Pending";
        oPayload.requisition_ID = null;
        oPayload.priorityProcessedAt = null;
      } else if (sKey === "TEST_POSTING_REQUISITIONS") {
        oPayload.posting_ID = oSource.posting_ID || "";
        oPayload.requisition_ID = "";
        oPayload.isPrimary = false;
      } else if (sKey === "TEST_BIDS") {
        oPayload.bidEventId = this._copyBusinessKey(oSource.bidEventId, 30, iIndex);
        oPayload.disposition = "Submitted";
        oPayload.priorityStatus = "Pending";
        oPayload.priorityAssignedAt = null;
        oPayload.priorityRun_ID = null;
        oPayload.priorityRule_ID = null;
        oPayload.bidSequence = null;
        oPayload.lastAction_ID = null;
        oPayload.lastActionReason_ID = null;
        oPayload.lastActionDate = null;
      }
      oPayload.isDeleted = false;
      oPayload.deletedAt = null;
      oPayload.deletedBy = null;
      return oPayload;
    },

    onDuplicateTestDataRows: function() {
      const sKey = this._getUiModel().getProperty("/testDataTableKey");
      const oDefinition = this._testDataDefinition();
      if (!oDefinition) return;
      const oTable = this.byId(oDefinition.tableId);
      const aSelectedItems = oTable.getSelectedItems();
      if (!aSelectedItems.length) {
        MessageToast.show(this._getText("selectRowsToDuplicate"));
        return;
      }
      const oBinding = oTable.getBinding("items");
      aSelectedItems.forEach(function(oItem, iIndex) {
        const oSource = oItem.getBindingContext().getObject();
        oBinding.create(this._duplicateTestDataPayload(sKey, oSource, iIndex + 1));
      }.bind(this));
      oTable.removeSelections(true);
      this._markDirty();
      MessageToast.show(`${aSelectedItems.length} duplicate row(s) added. Review generated keys and relationships before Save.`);
    },


    _ensureEmailReferenceDataLoaded: function(bForce) {
      const oRefModel = this.getView().getModel("emailRef");
      const mActionNames = oRefModel && oRefModel.getProperty("/actionNames") || {};
      const aEmailTypes = oRefModel && oRefModel.getProperty("/emailTypes") || [];

      if (!bForce && Object.keys(mActionNames).length > 0 && aEmailTypes.length > 0) {
        return Promise.resolve(true);
      }
      if (this._emailReferenceLoadPromise) {
        return this._emailReferenceLoadPromise;
      }

      const oModel = this._getAdminModel();
      if (!oModel || typeof oModel.bindList !== "function") {
        return Promise.resolve(false);
      }

      this._emailReferenceLoadPromise = Promise.resolve(this._loadEmailReferenceData())
        .then(function() {
          const mLoadedActions = oRefModel.getProperty("/actionNames") || {};
          const aLoadedEmailTypes = oRefModel.getProperty("/emailTypes") || [];
          return Object.keys(mLoadedActions).length > 0 && aLoadedEmailTypes.length > 0;
        })
        .finally(function() {
          this._emailReferenceLoadPromise = null;
        }.bind(this));

      return this._emailReferenceLoadPromise;
    },

    _loadEmailReferenceData: async function() {
      const oModel = this._getAdminModel();
      const oRefModel = this.getView().getModel("emailRef");

      // Load the two reference lists independently. A failure in Email Template
      // configuration must never suppress the Action descriptions (and vice versa).
      try {
        const aActionContexts = await oModel
          .bindList("/ApplicantActions", null, [new Sorter("ActionDesc", false)])
          .requestContexts(0, 1000);
        const mActionNames = {};
        aActionContexts.forEach(function(oContext) {
          const oAction = oContext.getObject();
          const sActionType = String(oAction.ActionType);
          mActionNames[sActionType] = String(oAction.ActionDesc || "").trim() || `Action ${sActionType}`;
        });
        oRefModel.setProperty("/actionNames", mActionNames);
      } catch (oActionError) {
        oRefModel.setProperty("/actionNames", {});
        console.warn("[BidConnect Admin] Action descriptions could not be loaded for email mapping.", oActionError);
        MessageToast.show("Action descriptions could not be loaded. Use Refresh to try again.");
      }

      try {
        // Multiple configured rows may now share one Email Type and differ only
        // by Variation Factor. Keep the Action/Reason Email Type dropdown unique.
        const aEmailContexts = await oModel
          .bindList("/EmailMainConfigurations", null, [new Sorter("emailDescription", false)])
          .requestContexts(0, 1000);
        const mEmailTypes = new Map();
        aEmailContexts
          .map(function(oContext) { return oContext.getObject(); })
          .filter(function(oEmail) { return oEmail.enabled !== false; })
          .forEach(function(oEmail) {
            const sType = String(oEmail.emailType || "").trim();
            if (!sType) return;
            const sDescription = String(oEmail.emailDescription || "").trim();
            const bDefault = !String(oEmail.variationFactor || "").trim();
            const oExisting = mEmailTypes.get(sType);
            if (!oExisting || (bDefault && !oExisting.isDefault)) {
              mEmailTypes.set(sType, {
                key: sType,
                text: sDescription ? `${sType} - ${sDescription}` : sType,
                isDefault: bDefault
              });
            }
          });
        const aEmailTypes = Array.from(mEmailTypes.values())
          .map(function(oType) { return { key: oType.key, text: oType.text }; })
          .sort(function(a, b) { return a.key.localeCompare(b.key); });
        oRefModel.setProperty("/emailTypes", aEmailTypes);
      } catch (oEmailError) {
        oRefModel.setProperty("/emailTypes", []);
        console.warn("[BidConnect Admin] Email Template Config reference values could not be loaded.", oEmailError);
        MessageToast.show("Email Template Config values could not be loaded. Use Refresh to try again.");
      }

      try {
        const oVariationOperation = oModel.bindContext("/getEmailVariationFactorOptions(...)");
        await oVariationOperation.execute();
        const vResult = oVariationOperation.getBoundContext() && oVariationOperation.getBoundContext().getObject();
        const sJson = typeof vResult === "string" ? vResult : vResult && (vResult.value || vResult.getEmailVariationFactorOptions) || "{}";
        const vCatalog = JSON.parse(String(sJson || "{}"));
        let aFactorKeys = [];
        let aVariationValues = [];

        // UI-109 expects the governed factor/value catalog. Retain compatibility
        // with the UI-108 flat response during rolling BAS updates.
        if (Array.isArray(vCatalog)) {
          const mFactorKeys = new Map();
          vCatalog.forEach(function(oOption) {
            const sFactorKey = String(oOption && oOption.factorKey || "").trim();
            if (!sFactorKey) return;
            if (!mFactorKeys.has(sFactorKey)) {
              mFactorKeys.set(sFactorKey, { key: sFactorKey, text: String(oOption.factorLabel || sFactorKey) });
            }
            aVariationValues.push({
              key: String(oOption.key || ""),
              text: String(oOption.value || ""),
              factorKey: sFactorKey
            });
          });
          aFactorKeys = [{ key: "", text: "Default - no variation" }].concat(Array.from(mFactorKeys.values()));
        } else {
          aFactorKeys = Array.isArray(vCatalog.factors) ? vCatalog.factors : [];
          aVariationValues = Array.isArray(vCatalog.values) ? vCatalog.values : [];
        }

        if (!aFactorKeys.some(function(oFactor) { return String(oFactor && oFactor.key || "") === ""; })) {
          aFactorKeys.unshift({ key: "", text: "Default - no variation" });
        }
        oRefModel.setProperty("/variationFactorKeys", aFactorKeys);
        oRefModel.setProperty("/variationValues", aVariationValues);
      } catch (oVariationError) {
        oRefModel.setProperty("/variationFactorKeys", [{ key: "", text: "Default - no variation" }]);
        oRefModel.setProperty("/variationValues", []);
        console.warn("[BidConnect Admin] Variation Factor/Value options could not be loaded.", oVariationError);
        MessageToast.show("Variation Factor values could not be loaded. Use Refresh to try again.");
      }

      try {
        const aBlockContexts = await oModel
          .bindList("/EmailTextBlocks", null, [new Sorter("symbolicName", false)])
          .requestContexts(0, 1000);
        const aBlockResolvers = aBlockContexts
          .map(function(oContext) { return oContext.getObject(); })
          .filter(function(oBlock) { return oBlock.enabled !== false && String(oBlock.symbolicName || "").trim(); })
          .map(function(oBlock) {
            const sName = String(oBlock.symbolicName || "").trim().replace(/^<|>$/g, "");
            const sPreview = String(oBlock.symbolicText || "").replace(/\s+/g, " ").trim();
            return {
              key: `TEXTBLOCK:${sName.toLowerCase()}`,
              resolverKey: sName,
              resolutionType: "TEXT_BLOCK",
              text: `[Text Block] ${sName}${sPreview ? ` - ${sPreview.slice(0, 70)}` : ""}`
            };
          });
        this._getUiModel().setProperty("/emailVariableResolverOptions", EMAIL_VARIABLE_RESOLVER_CATALOG.concat(aBlockResolvers));
      } catch (oBlockError) {
        this._getUiModel().setProperty("/emailVariableResolverOptions", EMAIL_VARIABLE_RESOLVER_CATALOG.slice());
        console.warn("[BidConnect Admin] Email Text Block resolver options could not be loaded.", oBlockError);
      }
    },

    formatEmailVariableResolverSelection: function(sResolutionType, sResolverKey) {
      const sType = String(sResolutionType || "DEFAULT").trim().toUpperCase();
      const sKey = String(sResolverKey || "").trim();
      if (sType === "TEXT_BLOCK" && sKey) return `TEXTBLOCK:${sKey.toLowerCase()}`;
      if ((sType === "DATA_FIELD" || sType === "DERIVED") && sKey) return `CTX:${sKey}`;
      return "__DEFAULT__";
    },

    formatEmailVariableResolverDisplay: function(sResolutionType, sResolverKey, aResolverOptions) {
      const sSelectedKey = this.formatEmailVariableResolverSelection(sResolutionType, sResolverKey);
      const aOptions = Array.isArray(aResolverOptions) ? aResolverOptions : [];
      const oMatch = aOptions.find(function(oOption) {
        return oOption && String(oOption.key || "") === sSelectedKey;
      });
      if (oMatch && oMatch.text) return String(oMatch.text);

      const sType = String(sResolutionType || "DEFAULT").trim().toUpperCase();
      const sKey = String(sResolverKey || "").trim();
      if (!sKey || sType === "DEFAULT") return "Use configured Default Value";
      if (sType === "TEXT_BLOCK") return `[Text Block] ${sKey}`;
      return sKey;
    },

    onEmailVariableResolverChange: function(oEvent) {
      const oSelect = oEvent.getSource();
      const oRowContext = oSelect.getBindingContext();
      const oSelectedItem = oEvent.getParameter("selectedItem");
      const oOptionContext = oSelectedItem && oSelectedItem.getBindingContext("ui");
      const oOption = oOptionContext && oOptionContext.getObject();
      if (!oRowContext || !oOption) return;
      oRowContext.setProperty("resolverKey", oOption.resolverKey || null, UPDATE_GROUP);
      oRowContext.setProperty("resolutionType", oOption.resolutionType || "DEFAULT", UPDATE_GROUP);
      this._markDirty();
    },

    formatActionName: function(vActionType, mActionNames) {
      const sActionType = vActionType === null || vActionType === undefined ? "" : String(vActionType);
      const sActionName = mActionNames && mActionNames[sActionType];
      return sActionName || (sActionType ? `Action ${sActionType}` : "");
    },

    _loadEmailActionMappings: async function() {
      const oAdminModel = this._getAdminModel();
      const oMappingModel = this.getView().getModel("emailMapping");
      if (!oAdminModel || !oMappingModel) return false;

      await this._ensureEmailReferenceDataLoaded();
      const mActionNames = this.getView().getModel("emailRef").getProperty("/actionNames") || {};
      try {
        const aContexts = await oAdminModel
          .bindList("/ApplicantActionReasons", null, [new Sorter("DisplayOrder", false), new Sorter("ID", false)], null, { $$updateGroupId: UPDATE_GROUP })
          .requestContexts(0, 1000);
        this._emailMappingContexts = new Map();
        const aPersistedContexts = aContexts.filter(function(oContext) {
          return !(typeof oContext.isTransient === "function" && oContext.isTransient());
        });
        const aRows = aPersistedContexts.map(function(oContext) {
          const oRow = Object.assign({}, oContext.getObject());
          const sActionType = String(oRow.ActionType === null || oRow.ActionType === undefined ? "" : oRow.ActionType);
          oRow.ActionName = mActionNames[sActionType] || (sActionType ? `Action ${sActionType}` : "");
          if (oRow.EmailEnabled !== true) {
            oRow.EmailType = null;
            oRow.EmailMode = "REVIEW";
          }
          this._emailMappingContexts.set(String(oRow.ID), oContext);
          return oRow;
        }.bind(this));
        oMappingModel.setProperty("/rows", aRows);
        setTimeout(this._applyEmailConfigSearchAndSort.bind(this), 0);
        return true;
      } catch (oError) {
        console.warn("[BidConnect Admin] Action/Reason email mappings could not be loaded.", oError);
        MessageBox.error(this._messageFromError(oError));
        return false;
      }
    },

    _syncEmailMappingField: function(oEvent, sField) {
      const oSource = oEvent.getSource();
      const oJsonContext = oSource.getBindingContext("emailMapping");
      if (!oJsonContext) return null;
      const oRow = oJsonContext.getObject();
      const oODataContext = this._emailMappingContexts && this._emailMappingContexts.get(String(oRow.ID));
      if (!oODataContext) return null;
      if (typeof oODataContext.isTransient === "function" && oODataContext.isTransient()) {
        MessageToast.show("Save the new Action/Reason before configuring its email mapping.");
        return null;
      }
      let vValue;
      if (sField === "EmailEnabled") {
        vValue = Boolean(oEvent.getParameter("selected"));
      } else {
        vValue = oSource.getSelectedKey();
      }
      oJsonContext.setProperty(sField, vValue);
      oODataContext.setProperty(sField, vValue, UPDATE_GROUP);
      return { row: oRow, jsonContext: oJsonContext, odataContext: oODataContext, value: vValue };
    },

    _getEmailConfigDefinition: function() {
      return EMAIL_CONFIG_DEFINITIONS[this._getUiModel().getProperty("/emailConfigTableKey")];
    },

    _applyEmailConfigSearchAndSort: function() {
      const oDefinition = this._getEmailConfigDefinition();
      const oTable = oDefinition && this.byId(oDefinition.tableId);
      const oBinding = oTable && oTable.getBinding("items");
      if (!oBinding) return false;
      const sSearch = String(this._getUiModel().getProperty("/emailConfigSearch") || "").trim();
      const aFilters = [];
      if (sSearch) {
        (oDefinition.searchFields || []).forEach(function(sField) {
          aFilters.push(new Filter(sField, FilterOperator.Contains, sSearch));
        });
        if (/^-?\d+$/.test(sSearch)) {
          (oDefinition.numericSearchFields || []).forEach(function(sField) {
            aFilters.push(new Filter(sField, FilterOperator.EQ, Number(sSearch)));
          });
        }
      }
      oBinding.filter(aFilters.length ? [new Filter({ filters: aFilters, and: false })] : [], FilterType.Application);
      const sSortField = this._getUiModel().getProperty("/emailConfigSortField") || oDefinition.sortOptions[0].key;
      const bDescending = Boolean(this._getUiModel().getProperty("/emailConfigSortDescending"));
      const aSorters = [new Sorter(sSortField, bDescending)];
      if (this._getUiModel().getProperty("/emailConfigTableKey") === "EMAIL_ACTION_MAPPING" && sSortField !== "DisplayOrder") {
        aSorters.push(new Sorter("DisplayOrder", false));
      }
      oBinding.sort(aSorters);
      return true;
    },

    onEmailConfigTableChange: function(oEvent) {
      const sKey = oEvent.getSource().getSelectedKey();
      const oDefinition = EMAIL_CONFIG_DEFINITIONS[sKey];
      const oUiModel = this._getUiModel();
      oUiModel.setProperty("/emailConfigTableKey", sKey);
      oUiModel.setProperty("/emailConfigSearch", "");
      oUiModel.setProperty("/emailConfigSortOptions", oDefinition.sortOptions);
      oUiModel.setProperty("/emailConfigSortField", oDefinition.sortOptions[0].key);
      oUiModel.setProperty("/emailConfigSortDescending", false);
      if (sKey === "EMAIL_ACTION_MAPPING") {
        this._loadEmailActionMappings();
      }
      if (sKey === "EMAIL_LOGS") {
        const oLogTable = this.byId("emailLogsTable");
        const oLogBinding = oLogTable && oLogTable.getBinding("items");
        if (oLogBinding) oLogBinding.refresh();
      }
      setTimeout(this._applyEmailConfigSearchAndSort.bind(this), 0);
    },

    onEmailConfigSearch: function(oEvent) {
      this._getUiModel().setProperty("/emailConfigSearch", oEvent.getParameter("newValue") || "");
      this._applyEmailConfigSearchAndSort();
    },

    onEmailConfigSortChange: function(oEvent) {
      this._getUiModel().setProperty("/emailConfigSortField", oEvent.getSource().getSelectedKey());
      this._applyEmailConfigSearchAndSort();
    },

    onEmailConfigSortDirection: function() {
      const oUiModel = this._getUiModel();
      oUiModel.setProperty("/emailConfigSortDescending", !oUiModel.getProperty("/emailConfigSortDescending"));
      this._applyEmailConfigSearchAndSort();
    },

    _parseEmailVariationForUi: function(sVariationFactor) {
      const sRaw = String(sVariationFactor || "").trim();
      if (!sRaw) return { factorKey: "", value: "", canonical: "" };
      const iSeparator = sRaw.indexOf("=");
      if (iSeparator <= 0) return { factorKey: "", value: "", canonical: sRaw };
      const sFactorKey = sRaw.slice(0, iSeparator).trim().toUpperCase();
      const sEncodedValue = sRaw.slice(iSeparator + 1);
      let sValue = sEncodedValue;
      try {
        sValue = decodeURIComponent(sEncodedValue);
      } catch (oError) {
        // Keep the raw value visible if a historical row contains malformed encoding.
      }
      return { factorKey: sFactorKey, value: String(sValue || "").trim(), canonical: sRaw };
    },

    formatEmailVariationFactorKey: function(sVariationFactor) {
      return this._parseEmailVariationForUi(sVariationFactor).factorKey;
    },

    formatEmailVariationValue: function(sVariationFactor) {
      return this._parseEmailVariationForUi(sVariationFactor).value;
    },

    _emailVariationValueControl: function(oFactorControl) {
      const oRow = oFactorControl && oFactorControl.getParent && oFactorControl.getParent();
      const aCells = oRow && oRow.getCells ? oRow.getCells() : [];
      return aCells.find(function(oCell) {
        return oCell && typeof oCell.data === "function" && oCell.data("emailVariationRole") === "value";
      }) || null;
    },

    onEmailVariationFactorChange: function(oEvent) {
      const oComboBox = oEvent.getSource();
      const oContext = oComboBox.getBindingContext();
      if (!oContext) return;

      const sCurrent = String(oContext.getProperty("variationFactor") || "").trim();
      const oCurrent = this._parseEmailVariationForUi(sCurrent);
      const sEnteredText = String(oComboBox.getValue() || "").trim();
      const oSelectedItem = oComboBox.getSelectedItem();

      if (sEnteredText && !oSelectedItem) {
        oComboBox.setSelectedKey(oCurrent.factorKey);
        MessageToast.show("Select a governed Variation Factor from the dropdown.");
        return;
      }

      const sFactorKey = oSelectedItem ? String(oComboBox.getSelectedKey() || "").trim() : "";
      const bKeepExistingValue = Boolean(sFactorKey && oCurrent.factorKey === sFactorKey && oCurrent.value);
      const sNextVariation = !sFactorKey
        ? ""
        : (bKeepExistingValue ? sCurrent : `${sFactorKey}=`);

      oContext.setProperty("variationFactor", sNextVariation, UPDATE_GROUP);
      const oValueControl = this._emailVariationValueControl(oComboBox);
      if (oValueControl) {
        oValueControl.destroyItems();
        oValueControl.setSelectedKey("");
        oValueControl.setValue(bKeepExistingValue ? oCurrent.value : "");
      }
      this._markDirty();
    },

    onEmailVariationValueLoadItems: function(oEvent) {
      const oComboBox = oEvent.getSource();
      const oContext = oComboBox.getBindingContext();
      const oRefModel = this.getView().getModel("emailRef");
      const oCurrent = this._parseEmailVariationForUi(oContext && oContext.getProperty("variationFactor"));
      const aValues = oRefModel && oRefModel.getProperty("/variationValues") || [];

      oComboBox.destroyItems();
      if (!oCurrent.factorKey) return;

      aValues
        .filter(function(oOption) { return String(oOption && oOption.factorKey || "") === oCurrent.factorKey; })
        .forEach(function(oOption) {
          oComboBox.addItem(new Item({
            key: String(oOption.key || ""),
            text: String(oOption.text || oOption.value || "")
          }));
        });

      if (oCurrent.value && oComboBox.getItemByKey(oCurrent.canonical)) {
        oComboBox.setSelectedKey(oCurrent.canonical);
      }
    },

    onEmailVariationValueChange: function(oEvent) {
      const oComboBox = oEvent.getSource();
      const oContext = oComboBox.getBindingContext();
      if (!oContext) return;

      const oCurrent = this._parseEmailVariationForUi(oContext.getProperty("variationFactor"));
      if (!oCurrent.factorKey) {
        oComboBox.setSelectedKey("");
        oComboBox.setValue("");
        return;
      }

      const oSelectedItem = oComboBox.getSelectedItem();
      if (!oSelectedItem) {
        const sEnteredText = String(oComboBox.getValue() || "").trim();
        oComboBox.setSelectedKey(oCurrent.value ? oCurrent.canonical : "");
        oComboBox.setValue(oCurrent.value || "");
        if (sEnteredText) {
          MessageToast.show("Select a governed Variation Value from the dropdown; free text is not allowed.");
        }
        return;
      }

      const sCanonical = String(oComboBox.getSelectedKey() || "").trim();
      if (!sCanonical || !sCanonical.startsWith(`${oCurrent.factorKey}=`)) {
        oComboBox.setSelectedKey(oCurrent.value ? oCurrent.canonical : "");
        oComboBox.setValue(oCurrent.value || "");
        MessageToast.show("Select a Variation Value that belongs to the selected Variation Factor.");
        return;
      }

      oContext.setProperty("variationFactor", sCanonical, UPDATE_GROUP);
      this._markDirty();
    },

    _validateEmailVariationDrafts: function() {
      const oTable = this.byId("emailMainConfigTable");
      const aItems = oTable && oTable.getItems ? oTable.getItems() : [];
      const oInvalidItem = aItems.find(function(oItem) {
        const oContext = oItem.getBindingContext();
        const sVariationFactor = String(oContext && oContext.getProperty("variationFactor") || "").trim();
        return sVariationFactor && sVariationFactor.endsWith("=");
      });
      if (!oInvalidItem) return true;
      MessageBox.error("Select a Variation Value for every maintained Variation Factor before saving Email Template Config.");
      return false;
    },

    onEmailMappingEnabledChange: function(oEvent) {
      const oSync = this._syncEmailMappingField(oEvent, "EmailEnabled");
      if (!oSync) return;
      const sNow = new Date().toISOString();
      if (!oSync.value) {
        oSync.jsonContext.setProperty("EmailType", null);
        oSync.jsonContext.setProperty("EmailMode", "REVIEW");
        oSync.odataContext.setProperty("EmailType", null, UPDATE_GROUP);
        oSync.odataContext.setProperty("EmailMode", "REVIEW", UPDATE_GROUP);
      } else if (!oSync.row.EmailMode) {
        oSync.jsonContext.setProperty("EmailMode", "REVIEW");
        oSync.odataContext.setProperty("EmailMode", "REVIEW", UPDATE_GROUP);
      }
      oSync.jsonContext.setProperty("LstUpdDt", sNow);
      oSync.odataContext.setProperty("LstUpdDt", sNow, UPDATE_GROUP);
      this._markDirty();
    },

    onEmailMappingFieldChange: function(oEvent) {
      const sField = oEvent.getSource().data("field");
      const oSync = this._syncEmailMappingField(oEvent, sField);
      if (!oSync) return;
      const sNow = new Date().toISOString();
      oSync.jsonContext.setProperty("LstUpdDt", sNow);
      oSync.odataContext.setProperty("LstUpdDt", sNow, UPDATE_GROUP);
      this._markDirty();
    },

    onRefreshEmailLogs: function() {
      this._ensureEmailReferenceDataLoaded(true);
      const oLogTable = this.byId("emailLogsTable");
      const oLogBinding = oLogTable && oLogTable.getBinding("items");
      if (oLogBinding) oLogBinding.refresh();
      this._loadEmailActionMappings();
      setTimeout(this._applyEmailConfigSearchAndSort.bind(this), 0);
      MessageToast.show("Email communication data refreshed.");
    },

    _emailConfigDefinition: function() {
      const sKey = this._getUiModel().getProperty("/emailConfigTableKey");
      const sNow = new Date().toISOString();
      const mDefinitions = {
        EMAIL_MAIN_CONFIG: { tableId:"emailMainConfigTable", label:"Email Main Configuration", payload:{ emailType:"", variationFactor:"", emailDescription:"", emTo:"", ccRecipients:"", bccRecipients:"", responseRecipients:"", subject:"", body:"", attachmentCode:"", importance:1, followUpWait:0, followUpOn:"", sourceOperatorId:"BIDCONNECT", sourceUpdatedAt:sNow, sourceId:null, enabled:true } },
        EMAIL_RECIPIENTS: { tableId:"emailRecipientsTable", label:"Email Recipient", payload:{ symbolicName:"", emailAddress:"", enabled:true } },
        EMAIL_TEXT_BLOCKS: { tableId:"emailTextBlocksTable", label:"Email Text Block", payload:{ symbolicName:"", symbolicText:"", enabled:true } }
      };
      return mDefinitions[sKey];
    },

    onAddEmailConfigRow: function() {
      const oDefinition = this._emailConfigDefinition();
      if (oDefinition) this._createReferenceRow(oDefinition.tableId, oDefinition.payload);
    },

    onDeleteEmailConfigRow: function() {
      const oDefinition = this._emailConfigDefinition();
      if (oDefinition) this._deleteReferenceRow(oDefinition.tableId, oDefinition.label);
    },

    _adminCsvTableKey: function(sArea) {
      if (sArea === "config") return this._getUiModel().getProperty("/configTableKey");
      if (sArea === "picklist") return this._getUiModel().getProperty("/picklistTableKey");
      if (sArea === "bidAction") return this._getUiModel().getProperty("/bidActionTableKey");
      if (sArea === "testData") return this._getUiModel().getProperty("/testDataTableKey");
      if (sArea === "email") return this._getUiModel().getProperty("/emailConfigTableKey");
      return "";
    },

    _downloadCsv: function(sFileName, sContent) {
      const oBlob = new Blob([sContent], { type: "text/csv;charset=utf-8" });
      const sUrl = URL.createObjectURL(oBlob);
      const oLink = document.createElement("a");
      oLink.href = sUrl;
      oLink.download = sFileName;
      document.body.appendChild(oLink);
      oLink.click();
      document.body.removeChild(oLink);
      URL.revokeObjectURL(sUrl);
    },

    _requestAdminCsvExport: async function(sTableKey, bExportAll) {
      const oOperation = this._getAdminModel().bindContext("/exportAdminTable(...)");
      oOperation.setParameter("tableKey", sTableKey);
      oOperation.setParameter("exportAll", Boolean(bExportAll));
      await oOperation.execute();
      return oOperation.getBoundContext().getObject();
    },

    _downloadAdminCsvResult: function(oResult) {
      this._downloadCsv(oResult.fileName, oResult.csvContent);
      const iExported = Number(oResult.rowCount || 0);
      const iTotal = Number(oResult.totalRowCount || iExported);
      MessageToast.show(iExported === iTotal
        ? `${iExported.toLocaleString()} row(s) exported.`
        : `${iExported.toLocaleString()} of ${iTotal.toLocaleString()} row(s) exported.`);
    },

    onExportAdminCsv: async function(oEvent) {
      if (this._hasPendingChanges()) {
        MessageBox.information("Save pending changes before exporting the persisted table.");
        return;
      }
      const sArea = oEvent.getSource().data("area");
      const sTableKey = this._adminCsvTableKey(sArea);
      const oPage = this.byId("adminPage");
      try {
        oPage.setBusy(true);
        const oResult = await this._requestAdminCsvExport(sTableKey, false);
        oPage.setBusy(false);

        if (oResult.truncated === true) {
          const iTotal = Number(oResult.totalRowCount || 0);
          const sDownloadAll = "Download All";
          const sDownloadDefault = "Download First 5,000";
          MessageBox.warning(
            `This table contains ${iTotal.toLocaleString()} persisted rows. The standard CSV export limit is 5,000 rows. Would you like to download all ${iTotal.toLocaleString()} rows?`,
            {
              title: "Large CSV Export",
              actions: [sDownloadAll, sDownloadDefault, MessageBox.Action.CANCEL],
              emphasizedAction: sDownloadAll,
              onClose: async function(sAction) {
                if (sAction === sDownloadDefault) {
                  this._downloadAdminCsvResult(oResult);
                  return;
                }
                if (sAction !== sDownloadAll) return;
                try {
                  oPage.setBusy(true);
                  const oFullResult = await this._requestAdminCsvExport(sTableKey, true);
                  this._downloadAdminCsvResult(oFullResult);
                } catch (oError) {
                  MessageBox.error(this._messageFromError(oError));
                } finally {
                  oPage.setBusy(false);
                }
              }.bind(this)
            }
          );
          return;
        }

        this._downloadAdminCsvResult(oResult);
      } catch (oError) {
        oPage.setBusy(false);
        MessageBox.error(this._messageFromError(oError));
      }
    },

    onImportAdminCsv: function(oEvent) {
      const oUploader = oEvent.getSource();
      const oFile = oEvent.getParameter("files") && oEvent.getParameter("files")[0];
      const sArea = oUploader.data("area");
      const fnClear = function() { oUploader.clear(); };
      if (!oFile) return;
      if (this._hasPendingChanges()) {
        fnClear();
        MessageBox.information("Save or cancel pending changes before importing a CSV file.");
        return;
      }
      if (!/\.csv$/i.test(oFile.name)) {
        fnClear();
        MessageBox.error("Select a CSV file.");
        return;
      }
      const oReader = new FileReader();
      oReader.onload = function(oLoadEvent) {
        const sCsv = String(oLoadEvent.target.result || "");
        const bTestData = sArea === "testData";
        const bEmailMapping = sArea === "email" && this._adminCsvTableKey(sArea) === "EMAIL_ACTION_MAPPING";
        const bMergeOnly = bTestData || bEmailMapping;
        const sImportMessage = bTestData
          ? "Test-data CSV import merges rows by key. Existing related rows are never deleted."
          : bEmailMapping
            ? "Action/Reason mapping import updates only Email Active, Email Type, and Communication Mode on existing Action/Reason rows. Source Action/Reason records are never created, deleted, or renamed."
            : "Choose how the uploaded CSV should be applied.";
        MessageBox.warning(sImportMessage, {
          title: bTestData ? "Import Test Data" : bEmailMapping ? "Import Action/Reason Email Mapping" : "Import Administration Table",
          actions: bMergeOnly ? ["Merge Rows", MessageBox.Action.CANCEL] : ["Merge Rows", "Replace Table", MessageBox.Action.CANCEL],
          emphasizedAction: "Merge Rows",
          onClose: function(sAction) {
            if (sAction === MessageBox.Action.CANCEL) {
              fnClear();
              return;
            }
            this._executeAdminCsvImport(sArea, sCsv, sAction === "Replace Table" ? "REPLACE" : "MERGE", fnClear);
          }.bind(this)
        });
      }.bind(this);
      oReader.onerror = function() {
        fnClear();
        MessageBox.error("The CSV file could not be read.");
      };
      oReader.readAsText(oFile);
    },

    _executeAdminCsvImport: async function(sArea, sCsv, sMode, fnClear) {
      const sTableKey = this._adminCsvTableKey(sArea);
      const oPage = this.byId("adminPage");
      oPage.setBusy(true);
      try {
        const oOperation = this._getAdminModel().bindContext("/importAdminTable(...)");
        oOperation.setParameter("tableKey", sTableKey);
        oOperation.setParameter("csvContent", sCsv);
        oOperation.setParameter("mode", sMode);
        await oOperation.execute();
        const oResult = oOperation.getBoundContext().getObject();
        this._refreshConfigurationBindings();
        MessageBox.success(`${oResult.message}
Created: ${oResult.createdCount}
Updated: ${oResult.updatedCount}
Deleted: ${oResult.deletedCount}`, {
          title: "CSV Import Completed"
        });
      } catch (oError) {
        MessageBox.error(this._messageFromError(oError));
      } finally {
        if (fnClear) fnClear();
        oPage.setBusy(false);
      }
    },

    onSimulationModeSelect: function(oEvent) {
      const bSelected = Boolean(oEvent.getParameter("selected"));
      this._getUiModel().setProperty("/simulationMode", bSelected);
      if (!bSelected) {
        this._getUiModel().setProperty("/selectedRuleArchiveKey", "ACTIVE");
      }
    },

    onRunPriorityProcessing: async function() {
      const oUiModel = this._getUiModel();
      const sPostingId = String(oUiModel.getProperty("/runPostingId") || "").trim();
      const bForce = Boolean(oUiModel.getProperty("/forceReprocess"));
      const bSimulation = Boolean(oUiModel.getProperty("/simulationMode"));
      const sRuleSourceKey = String(oUiModel.getProperty("/selectedRuleArchiveKey") || "ACTIVE");
      const sRuleArchiveKey = bSimulation && sRuleSourceKey !== "ACTIVE" ? sRuleSourceKey : null;
      const sTimestamp = new Date().toISOString();
      const oPage = this.byId("adminPage");
      const oPriorityModel = this.getView().getModel("priority");
      oPage.setBusy(true);
      try {
        let oOperation;
        if (sPostingId) {
          oOperation = oPriorityModel.bindContext("/processPostingPriorities(...)");
          oOperation.setParameter("postingKey", null);
          oOperation.setParameter("postingId", sPostingId);
          oOperation.setParameter("scenario", "");
          oOperation.setParameter("correlationId", `ADMIN-${sPostingId}-${sTimestamp}`.slice(0, 120));
          oOperation.setParameter("forceReprocess", bForce);
          oOperation.setParameter("simulationMode", bSimulation);
          oOperation.setParameter("ruleArchiveKey", sRuleArchiveKey);
        } else {
          oOperation = oPriorityModel.bindContext("/processExpiredPostingPriorities(...)");
          oOperation.setParameter("asOf", sTimestamp);
          oOperation.setParameter("correlationIdPrefix", `ADMIN-BATCH-${sTimestamp}`.slice(0, 80));
          oOperation.setParameter("maxPostings", 500);
          oOperation.setParameter("simulationMode", bSimulation);
          oOperation.setParameter("ruleArchiveKey", sRuleArchiveKey);
        }
        await oOperation.execute();
        const oResult = oOperation.getBoundContext().getObject();
        let aSimulationResults = [];
        let aSimulationEvaluations = [];
        if (bSimulation && oResult.detailsJson) {
          try {
            const oDetails = JSON.parse(oResult.detailsJson);
            aSimulationResults = Array.isArray(oDetails) ? oDetails : (oDetails.postings || []);
            aSimulationEvaluations = aSimulationResults.flatMap((oPosting) =>
              (Array.isArray(oPosting.bids) ? oPosting.bids : []).map((oBid) => ({
                postingId: oPosting.postingId || "",
                ...oBid
              }))
            );
          } catch (oParseError) {
            console.warn("Simulation details could not be parsed.", oParseError);
          }
        }
        this._getUiModel().setProperty("/simulationResults", aSimulationResults);
        this._getUiModel().setProperty("/simulationEvaluations", aSimulationEvaluations);
        const sRunText = oResult.runId ? `\nRun: ${oResult.runId}` : "";
        MessageBox.success(
          `${oResult.message}${sRunText}\nStatus: ${oResult.status}`,
          { title: bSimulation ? "Priority Simulation" : "Priority Processing" }
        );
        if (!bSimulation) this.onRefreshRuns();
      } catch (oError) {
        MessageBox.error(this._messageFromError(oError));
      } finally {
        oPage.setBusy(false);
      }
    },

    onRunAwardProcessing: async function() {
      const oUiModel = this._getUiModel();
      const sAsOfDate = String(oUiModel.getProperty("/awardAsOfDate") || "").trim();
      const bSimulation = Boolean(oUiModel.getProperty("/awardSimulationMode"));
      const iRequestedMax = Number(oUiModel.getProperty("/awardMaxAwards") || 500);
      const iMaxAwards = Number.isFinite(iRequestedMax) ? Math.max(1, Math.min(Math.trunc(iRequestedMax), 2000)) : 500;
      const oAsOf = sAsOfDate ? new Date(sAsOfDate + "T12:00:00Z") : new Date();
      if (Number.isNaN(oAsOf.getTime())) {
        MessageBox.error("Enter a valid Award processing As Of date.");
        return;
      }

      const oPage = this.byId("adminPage");
      const oAwardModel = this.getView().getModel("awardProcessing");
      if (!oAwardModel) {
        MessageBox.error("Award Report-Date Processing service is not available. Restart the application after applying UI-128.");
        return;
      }

      oPage.setBusy(true);
      try {
        const sTimestamp = new Date().toISOString();
        const oOperation = oAwardModel.bindContext("/processDueAwards(...)");
        oOperation.setParameter("asOf", oAsOf.toISOString());
        oOperation.setParameter("correlationIdPrefix", `ADMIN-AWARD-${sTimestamp}`.slice(0, 80));
        oOperation.setParameter("maxAwards", iMaxAwards);
        oOperation.setParameter("simulationMode", bSimulation);
        await oOperation.execute();

        const oResult = oOperation.getBoundContext().getObject() || {};
        let aDetails = [];
        if (oResult.detailsJson) {
          try {
            const oParsed = JSON.parse(oResult.detailsJson);
            aDetails = Array.isArray(oParsed) ? oParsed : [];
          } catch (oParseError) {
            console.warn("Award processing details could not be parsed.", oParseError);
          }
        }
        oUiModel.setProperty("/awardProcessingResults", aDetails);
        MessageBox.success(
          `${oResult.message || "Award Report-Date Processing completed."}\n` +
          `Found: ${Number(oResult.awardsFound || 0)} | Processed: ${Number(oResult.awardsProcessed || 0)} | Errors: ${Number(oResult.awardErrors || 0)}`,
          { title: bSimulation ? "Award Processing Simulation" : "Award Report-Date Processing" }
        );
      } catch (oError) {
        MessageBox.error(this._messageFromError(oError));
      } finally {
        oPage.setBusy(false);
      }
    },

    onRefreshRuns: function() {
      const oRunsBinding = this.byId("runsTable").getBinding("items");
      const oEvaluationBinding = this.byId("evaluationsTable").getBinding("items");
      if (oRunsBinding) oRunsBinding.refresh();
      if (oEvaluationBinding) oEvaluationBinding.refresh();
    },

    onRunSelected: function(oEvent) {
      const oContext = oEvent.getSource().getBindingContext();
      this._bindEvaluationsForRun(oContext && oContext.getProperty("ID") || "");
    },

    _bindEvaluationsForRun: function(sRunId) {
      const oTable = this.byId("evaluationsTable");
      const oBinding = oTable && oTable.getBinding("items");
      if (!oBinding) return;
      oBinding.filter(sRunId
        ? [new Filter("run_ID", FilterOperator.EQ, sRunId)]
        : [new Filter("run_ID", FilterOperator.EQ, "00000000-0000-0000-0000-000000000000")]
      );
    },

    _messageFromError: function(oError) {
      try {
        const oBody = JSON.parse(oError.cause && oError.cause.error && oError.cause.error.message || "{}");
        return oBody.message || oError.message;
      } catch (oParseError) {
        return oError.message || "The operation failed.";
      }
    }
  });
});
