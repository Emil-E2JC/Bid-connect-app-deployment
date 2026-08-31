'use strict';

const cds = require('@sap/cds');
const crypto = require('crypto');
const { getDb } = require('./lib/shared/db');
const {
  SUPPORTED_COMPARISON_OPERATORS,
  SUPPORTED_SCENARIOS,
  isPriorityCode,
  normalizeLopRelationshipCriterion,
  stringValue,
  upper
} = require('./lib/BidPriorityEngine');
const {
  getVariationFactorOptions,
  normalizeVariationFactor,
  variationFactorIdentity
} = require('./lib/shared/email-template-variation');

const WRITABLE_ENTITY_NAMES = new Set([
  'BidPriorityRuleSets',
  'BidPriorityRules',
  'HeadquarterBidRights',
  'JobLOPs',
  'ServiceRepresentativeJobCodes',
  'EmailTemplates',
  'EmailMainConfigurations',
  'EmailRecipientGroups',
  'EmailTextBlocks',
  'EmailTemplateVariables',
  'UnionRules',
  'Locations',
  'Headquarters',
  'BidCodes',
  'ApplicantActions',
  'ApplicantActionReasons',
  'NextAvailableActions',
  'RequisitionStatuses',
  'RequisitionStatusReasons',
  'AwardDispositions',
  'NextAvailableAwardDispositions',
  'HowFilledOptions',
  'ContractSections',
  'BidUnits',
  'PicklistValues',
  'VacancyReasons',
  'JobCodes',
  'Unions',
  'Employees',
  'Positions',
  'Requisitions',
  'Postings',
  'PostingRequisitions',
  'BidSubmissions'
]);

const ADMIN_PRIORITY_SOURCES = new Set(['FIXED', 'LOP_OVERRIDE']);

const READ_ONLY_ENTITY_NAMES = new Set([
  'BidPriorityRuns',
  'BidPriorityEvaluations',
  'EmployeeSnapshots',
  'EmailLogs',
  'BidPriorityRuleArchives'
]);

const entityShortName = (target) => String(target && target.name || '').split('.').pop();
const one = async (query) => {
  const rows = await query.limit(1);
  return rows && rows[0] || null;
};

const normalizedCode = (value) => upper(value);
const normalizeBoolean = (value) => value === true || ['TRUE', '1', 'X', 'YES', 'Y'].includes(upper(value));

const RULE_CHECK_DEFINITIONS = [
  { flag: 'demotionClaimedCheckActive', value: 'demotionClaimedCheck', label: 'A-Rights Claimed', requiresValue: false },
  { flag: 'employeeStatusCheckActive', operator: 'employeeStatusCheckOperator', value: 'employeeStatusCheck', label: 'Employee Status' },
  { flag: 'employeeUnionCheckActive', operator: 'employeeUnionCheckOperator', value: 'employeeUnionCheck', label: 'Employee Union' },
  { flag: 'employeeFullTimePartTimeCheckActive', operator: 'employeeFullTimePartTimeCheckOperator', value: 'employeeFullTimePartTimeCheck', label: 'Employee FT/PT' },
  { flag: 'employeeHourlySalariedCheckActive', operator: 'employeeHourlySalariedCheckOperator', value: 'employeeHourlySalariedCheck', label: 'Hourly/Salary' },
  { flag: 'employeePersonnelSubAreaCheckActive', operator: 'employeePersonnelSubAreaCheckOperator', value: 'employeePersonnelSubAreaCheck', label: 'Personnel Subarea' },
  { flag: 'positionUnionCheckActive', operator: 'positionUnionCheckOperator', value: 'positionUnionCheck', label: 'Position Union' },
  { flag: 'lopRelationshipCheckActive', value: 'lopRelationshipCheck', label: 'LOP Relationship' },
  { flag: 'lopPayScaleCheckActive', value: 'lopPayScaleCheck', label: 'LOP Pay Scale', requiresValue: false },
  { flag: 'headquartersAreaCheckActive', value: 'headquartersAreaCheck', label: 'Headquarter Area' },
  { flag: 'serviceRepresentativeJobCheckActive', value: 'serviceRepresentativeJobCheck', label: 'Service Rep Job', requiresValue: false },
  { flag: 'minimumMonthsWithCompanyCheckActive', value: 'minimumMonthsWithCompany', label: 'LOP Minimum Months', requiresValue: false },
  { flag: 'customCheckCodeActive', value: 'customCheckCode', label: 'Custom Check' }
];

// Custom checks are intentionally retired from the current Rules Studio release.
// Keep their persisted fields for a future approved-check catalog, but exclude
// them from validation, configured-check counts and productive evaluation.
const ENABLED_RULE_CHECK_DEFINITIONS = RULE_CHECK_DEFINITIONS.filter(
  (definition) => definition.value !== 'customCheckCode'
);

const ALLOWED_LOP_RELATIONSHIP_CHECKS = new Set([
  'NOT_IN_LOP', 'IN_LOP', 'LOP_SAME_OR_HIGHER', 'LOP_NEXT_LOWER'
]);
const ALLOWED_HEADQUARTER_AREA_CHECKS = new Set(['IN_AREA', 'OUT_OF_AREA']);

const normalizeHeadquarterAreaCheck = (value) => {
  const normalized = upper(value).replace(/[\s_-]+/g, '');
  if (normalized === 'INAREA') return 'IN_AREA';
  if (normalized === 'OUTOFAREA' || normalized === 'NOTINAREA') return 'OUT_OF_AREA';
  return upper(value);
};

const isRuleCheckActive = (rule, definition) => {
  const flagValue = rule && rule[definition.flag];
  // Legacy fallback keeps pre-DB-012 rows safe if they are read before migration.
  if (flagValue === null || flagValue === undefined) {
    return stringValue(rule && rule[definition.value]) !== '';
  }
  return normalizeBoolean(flagValue);
};
const stampReferenceRow = (req) => {
  req.data.sourceLastUpdatedAt = new Date().toISOString();
  if (!stringValue(req.data.sourceOperatorId)) {
    req.data.sourceOperatorId = req.user && req.user.id || 'BIDCONNECT_ADMIN';
  }
};

const normalizeRulePayload = (data) => {
  if (data.prioritySource !== undefined) data.prioritySource = upper(data.prioritySource || 'FIXED');
  if (data.priorityCode !== undefined) data.priorityCode = normalizedCode(data.priorityCode) || null;
  if (data.customCheckCode !== undefined) data.customCheckCode = upper(data.customCheckCode) || null;
  if (data.lopRelationshipCheck !== undefined) {
    data.lopRelationshipCheck = normalizeLopRelationshipCriterion(data.lopRelationshipCheck) || null;
  }
  if (data.headquartersAreaCheck !== undefined) {
    data.headquartersAreaCheck = normalizeHeadquarterAreaCheck(data.headquartersAreaCheck) || null;
  }
  if (data.ruleSet_scenario !== undefined) data.ruleSet_scenario = upper(data.ruleSet_scenario);

  // Normalize flags before applying dependent value cleanup. OData clients can
  // submit Boolean values in several representations.
  RULE_CHECK_DEFINITIONS.forEach((definition) => {
    if (data[definition.flag] !== undefined) data[definition.flag] = normalizeBoolean(data[definition.flag]);
    if (definition.operator && data[definition.operator] !== undefined) {
      const operator = upper(data[definition.operator] || 'EQUALS');
      data[definition.operator] = SUPPORTED_COMPARISON_OPERATORS.has(operator) ? operator : 'EQUALS';
    }
  });

  // LOP Override is an explicit two-check rule: IN LOP and IN AREA. Persisting
  // those mandatory selections keeps the model, archive and UI aligned. Fixed
  // checks carry a criterion only while their activation flag is selected.
  if (data.prioritySource === 'LOP_OVERRIDE') {
    RULE_CHECK_DEFINITIONS.forEach((definition) => {
      if (definition.value === 'lopRelationshipCheck' || definition.value === 'headquartersAreaCheck') return;
      data[definition.flag] = false;
      data[definition.value] = null;
    });
    data.lopRelationshipCheckActive = true;
    data.lopRelationshipCheck = 'IN_LOP';
    data.headquartersAreaCheckActive = true;
    data.headquartersAreaCheck = 'IN_AREA';
  } else {
    if (data.lopRelationshipCheckActive === false) data.lopRelationshipCheck = null;
    if (data.headquartersAreaCheckActive === false) data.headquartersAreaCheck = null;
  }

  if (data.demotionClaimedCheckActive !== undefined) {
    data.demotionClaimedCheck = data.demotionClaimedCheckActive ? 'YES' : null;
  }
  if (data.isActive !== undefined) data.isActive = normalizeBoolean(data.isActive);
  if (data.stopOnMatch !== undefined) data.stopOnMatch = normalizeBoolean(data.stopOnMatch);
};

const normalizeStoredRuleChoiceValues = async (db) => {
  const { BidPriorityRules } = db.entities;
  const normalizationColumns = [
    'ID',
    'prioritySource',
    ...RULE_CHECK_DEFINITIONS.flatMap((definition) => [definition.flag, definition.value])
  ];
  const rows = await db.read(BidPriorityRules).columns(...normalizationColumns);

  let updatedCount = 0;
  for (const row of rows || []) {
    const cleanup = {};
    const isLopOverride = upper(row.prioritySource || 'FIXED') === 'LOP_OVERRIDE';

    if (isLopOverride) {
      RULE_CHECK_DEFINITIONS.forEach((definition) => {
        if (definition.value === 'lopRelationshipCheck' || definition.value === 'headquartersAreaCheck') return;
        if (normalizeBoolean(row[definition.flag])) cleanup[definition.flag] = false;
        if (stringValue(row[definition.value])) cleanup[definition.value] = null;
      });
      if (!normalizeBoolean(row.lopRelationshipCheckActive)) cleanup.lopRelationshipCheckActive = true;
      if (normalizeLopRelationshipCriterion(row.lopRelationshipCheck) !== 'IN_LOP') {
        cleanup.lopRelationshipCheck = 'IN_LOP';
      }
      if (!normalizeBoolean(row.headquartersAreaCheckActive)) cleanup.headquartersAreaCheckActive = true;
      if (normalizeHeadquarterAreaCheck(row.headquartersAreaCheck) !== 'IN_AREA') {
        cleanup.headquartersAreaCheck = 'IN_AREA';
      }
    } else {
      const lopActive = normalizeBoolean(row.lopRelationshipCheckActive);
      const normalizedLop = normalizeLopRelationshipCriterion(row.lopRelationshipCheck);
      if (!lopActive || !ALLOWED_LOP_RELATIONSHIP_CHECKS.has(normalizedLop)) {
        if (lopActive) cleanup.lopRelationshipCheckActive = false;
        if (stringValue(row.lopRelationshipCheck)) cleanup.lopRelationshipCheck = null;
      } else if (normalizedLop !== row.lopRelationshipCheck) {
        cleanup.lopRelationshipCheck = normalizedLop;
      }

      const areaActive = normalizeBoolean(row.headquartersAreaCheckActive);
      const normalizedArea = normalizeHeadquarterAreaCheck(row.headquartersAreaCheck);
      if (!areaActive || !ALLOWED_HEADQUARTER_AREA_CHECKS.has(normalizedArea)) {
        if (areaActive) cleanup.headquartersAreaCheckActive = false;
        if (stringValue(row.headquartersAreaCheck)) cleanup.headquartersAreaCheck = null;
      } else if (normalizedArea !== row.headquartersAreaCheck) {
        cleanup.headquartersAreaCheck = normalizedArea;
      }
    }

    if (Object.keys(cleanup).length) {
      await db.update(BidPriorityRules).set(cleanup).where({ ID: row.ID });
      updatedCount += 1;
    }
  }
  return updatedCount;
};

const validateRulePayload = (req) => {
  normalizeRulePayload(req.data);
  const data = req.data;
  if (data.ruleSet_scenario && !SUPPORTED_SCENARIOS.has(data.ruleSet_scenario)) {
    req.error(400, `Scenario must be one of ${Array.from(SUPPORTED_SCENARIOS).join(', ')}.`);
  }
  if (data.sequence !== undefined && (!Number.isInteger(Number(data.sequence)) || Number(data.sequence) <= 0)) {
    req.error(400, 'Rule sequence must be a positive whole number.');
  }
  const source = data.prioritySource;
  if (source && !ADMIN_PRIORITY_SOURCES.has(source)) {
    req.error(400, `Priority source must be one of ${Array.from(ADMIN_PRIORITY_SOURCES).join(', ')}.`);
  }
  if (data.priorityCode && !isPriorityCode(data.priorityCode)) {
    req.error(400, 'Priority Code must be 1 to 3 characters: A-Z or 0-9.');
  }
  if (data.effectiveFrom && data.effectiveTo && data.effectiveFrom > data.effectiveTo) {
    req.error(400, 'Rule Start Date must not be after Rule End Date.');
  }
  if (data.lopRelationshipCheck && !ALLOWED_LOP_RELATIONSHIP_CHECKS.has(data.lopRelationshipCheck)) {
    req.error(400, 'LOP Relationship must be NOT IN LOP, IN LOP, LOP SAME OR HIGHER, or LOP NEXT LOWER.');
  }
  if (data.headquartersAreaCheck && !ALLOWED_HEADQUARTER_AREA_CHECKS.has(data.headquartersAreaCheck)) {
    req.error(400, 'Headquarter Area must be IN AREA or OUT OF AREA.');
  }
  RULE_CHECK_DEFINITIONS.forEach((definition) => {
    if (!definition.operator || data[definition.operator] === undefined) return;
    if (!SUPPORTED_COMPARISON_OPERATORS.has(data[definition.operator])) {
      req.error(400, `${definition.label} operator must be EQUALS, NOT_EQUALS, BEGINS_WITH, or CONTAINS.`);
    }
  });
  const effectiveSource = source || (req.event === 'CREATE' ? 'FIXED' : '');
  if (effectiveSource === 'FIXED' && data.priorityCode !== undefined && !data.priorityCode) {
    req.error(400, 'A fixed-priority rule requires a Priority Code.');
  }
};

const validateOptionalPriorityCode = (req, fieldName, label) => {
  if (req.data[fieldName] === undefined) return;
  const code = normalizedCode(req.data[fieldName]);
  req.data[fieldName] = code || null;
  if (code && !isPriorityCode(code)) {
    req.error(400, `${label} must be 1 to 3 characters: A-Z or 0-9.`);
  }
};

const configuredChecks = (rule) => ENABLED_RULE_CHECK_DEFINITIONS.filter((definition) =>
  isRuleCheckActive(rule, definition)
);


const RULE_CSV_COLUMNS = [
  { name: 'ID', type: 'uuid' },
  { name: 'ruleSet_scenario', type: 'scenario' },
  { name: 'sequence', type: 'positiveInteger' },
  { name: 'description', type: 'string' },
  { name: 'prioritySource', type: 'prioritySource' },
  { name: 'priorityCode', type: 'priorityCode' },
  { name: 'effectiveFrom', type: 'date' },
  { name: 'effectiveTo', type: 'date' },
  { name: 'demotionClaimedCheckActive', type: 'boolean', defaultValue: false },
  { name: 'demotionClaimedCheck', type: 'string' },
  { name: 'employeeStatusCheckActive', type: 'boolean', defaultValue: false },
  { name: 'employeeStatusCheckOperator', type: 'comparisonOperator', defaultValue: 'EQUALS' },
  { name: 'employeeStatusCheck', type: 'string' },
  { name: 'employeeUnionCheckActive', type: 'boolean', defaultValue: false },
  { name: 'employeeUnionCheckOperator', type: 'comparisonOperator', defaultValue: 'EQUALS' },
  { name: 'employeeUnionCheck', type: 'string' },
  { name: 'employeeFullTimePartTimeCheckActive', type: 'boolean', defaultValue: false },
  { name: 'employeeFullTimePartTimeCheckOperator', type: 'comparisonOperator', defaultValue: 'EQUALS' },
  { name: 'employeeFullTimePartTimeCheck', type: 'string' },
  { name: 'employeeHourlySalariedCheckActive', type: 'boolean', defaultValue: false },
  { name: 'employeeHourlySalariedCheckOperator', type: 'comparisonOperator', defaultValue: 'EQUALS' },
  { name: 'employeeHourlySalariedCheck', type: 'string' },
  { name: 'employeePersonnelSubAreaCheckActive', type: 'boolean', defaultValue: false },
  { name: 'employeePersonnelSubAreaCheckOperator', type: 'comparisonOperator', defaultValue: 'EQUALS' },
  { name: 'employeePersonnelSubAreaCheck', type: 'string' },
  { name: 'positionUnionCheckActive', type: 'boolean', defaultValue: false },
  { name: 'positionUnionCheckOperator', type: 'comparisonOperator', defaultValue: 'EQUALS' },
  { name: 'positionUnionCheck', type: 'string' },
  { name: 'lopRelationshipCheckActive', type: 'boolean', defaultValue: false },
  { name: 'lopRelationshipCheckOperator', type: 'comparisonOperator', defaultValue: 'EQUALS' },
  { name: 'lopRelationshipCheck', type: 'string' },
  { name: 'lopPayScaleCheckActive', type: 'boolean', defaultValue: false },
  { name: 'lopPayScaleCheckOperator', type: 'comparisonOperator', defaultValue: 'EQUALS' },
  { name: 'lopPayScaleCheck', type: 'string' },
  { name: 'headquartersAreaCheckActive', type: 'boolean', defaultValue: false },
  { name: 'headquartersAreaCheckOperator', type: 'comparisonOperator', defaultValue: 'EQUALS' },
  { name: 'headquartersAreaCheck', type: 'string' },
  { name: 'serviceRepresentativeJobCheckActive', type: 'boolean', defaultValue: false },
  { name: 'serviceRepresentativeJobCheckOperator', type: 'comparisonOperator', defaultValue: 'EQUALS' },
  { name: 'serviceRepresentativeJobCheck', type: 'string' },
  { name: 'minimumMonthsWithCompanyCheckActive', type: 'boolean', defaultValue: false },
  { name: 'minimumMonthsWithCompany', type: 'nonNegativeInteger' },
  { name: 'customCheckCodeActive', type: 'boolean', defaultValue: false },
  { name: 'customCheckCode', type: 'stringUpper' },
  { name: 'isActive', type: 'boolean', defaultValue: true },
  { name: 'stopOnMatch', type: 'boolean', defaultValue: true },
  { name: 'notes', type: 'string' }
];

const RULE_CSV_COLUMN_NAMES = RULE_CSV_COLUMNS.map((column) => column.name);
const RULE_WRITABLE_FIELDS = RULE_CSV_COLUMN_NAMES.filter((name) => !['ID', 'ruleSet_scenario'].includes(name));
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;


const ADMIN_TABLES = {
  HEADQUARTER_BID_RIGHTS: {
    entity: 'HeadquarterBidRights', fileName: 'BidConnect_Headquarter_Bid_Rights.csv', keyFields: ['ID'], uuidKey: true,
    columns: [
      ['ID', 'uuid'], ['jobCode_code', 'string'], ['laborAgreementDept', 'string'], ['headquarter_code', 'string'],
      ['personnelSubArea', 'string'], ['beginDate', 'date'], ['endDate', 'date'], ['bidRightsCode', 'priorityCode'],
      ['isActive', 'boolean'], ['sourceOperatorId', 'string'], ['sourceLastUpdatedAt', 'string'], ['notes', 'string']
    ]
  },
  JOB_LOPS: {
    entity: 'JobLOPs', fileName: 'BidConnect_LOP_Relationships.csv', keyFields: ['ID'], uuidKey: true,
    columns: [
      ['ID', 'uuid'], ['jobCode_code', 'string'], ['relatedJobCode_code', 'string'], ['direction', 'stringUpper'],
      ['union_code', 'string'], ['beginDate', 'date'], ['endDate', 'date'], ['monthsWithCompany', 'integer'],
      ['payScale', 'string'], ['bidPriorityOverride', 'priorityCode'], ['mainLopIndicator', 'string'], ['isActive', 'boolean'],
      ['sourceOperatorId', 'string'], ['sourceLastUpdatedAt', 'string'], ['referenceNote', 'string']
    ]
  },
  SERVICE_REP_JOBS: {
    entity: 'ServiceRepresentativeJobCodes', fileName: 'BidConnect_Service_Representative_Jobs.csv', keyFields: ['ID'], uuidKey: true,
    columns: [
      ['ID', 'uuid'], ['jobCode_code', 'requiredString'], ['beginDate', 'date'], ['endDate', 'date'],
      ['isActive', 'boolean'], ['notes', 'string']
    ]
  },
  VACANCY_REASONS: {
    entity: 'VacancyReasons', fileName: 'BidConnect_Vacancy_Reasons.csv', keyFields: ['code'],
    columns: [['code', 'requiredString'], ['description', 'requiredString']]
  },
  SITES: {
    entity: 'Locations', fileName: 'BidConnect_Locations.csv', keyFields: ['code'],
    columns: [['code', 'requiredString'], ['description', 'requiredString']]
  },
  HEADQUARTERS: {
    entity: 'Headquarters', fileName: 'BidConnect_Headquarters.csv', keyFields: ['code'],
    columns: [['code', 'requiredString'], ['description', 'requiredString']]
  },
  BID_CODES: {
    entity: 'BidCodes', fileName: 'BidConnect_Bid_Codes.csv', keyFields: ['ID'],
    columns: [
      ['BidCodeId','integer'], ['StartDt','date'], ['EndDt','date'], ['ShortDesc','string'], ['LongDesc','string'], ['JobId','integer'],
      ['BidGrpCd','string'], ['HdqtrsCd','integer'], ['ContractDeptId','integer'], ['FullPartTimeCd','string'], ['WorkSchedGrpJB','string'],
      ['ShiftCd','string'], ['JobVacMsg','string'], ['LstUpdOprID','string'], ['LstUpdDt','timestamp'], ['ID','integer']
    ]
  },
  HOW_FILLED: {
    entity: 'HowFilledOptions', fileName: 'BidConnect_How_Filled.csv', keyFields: ['ID'],
    columns: [['HowFilledCd','integer'],['HowFilledDesc','requiredString'],['ID','integer'],['LstUpdOprId','string']]
  },
  CONTRACT_SECTIONS: {
    entity: 'ContractSections', fileName: 'BidConnect_Contract_Sections.csv', keyFields: ['ID'],
    columns: [['PrsnlSubArea','integer'],['ContractSectionCd','requiredString'],['ObsoleteCd','string'],['HowFilledCd','integer'],['ID','integer'],['LstUpdOprId','string']]
  },
  BID_UNITS: {
    entity: 'BidUnits', fileName: 'BidConnect_Bid_Units.csv', keyFields: ['code'],
    columns: [['code', 'requiredString'], ['description', 'requiredString']]
  },
  UNIONS: {
    entity: 'Unions', fileName: 'BidConnect_Unions.csv', keyFields: ['code'],
    columns: [['code', 'requiredString'], ['description', 'requiredString']]
  },
  JOB_CODES: {
    entity: 'JobCodes', fileName: 'BidConnect_Job_Codes.csv', keyFields: ['code'],
    columns: [['code', 'requiredString'], ['description', 'requiredString']]
  },
  PICKLIST_VALUES: {
    entity: 'PicklistValues', fileName: 'BidConnect_Generic_Picklists.csv', keyFields: ['ID'], uuidKey: true,
    columns: [
      ['ID', 'uuid'], ['tableName', 'requiredString'], ['sourceSystem', 'string'], ['code', 'requiredString'],
      ['description', 'requiredString'], ['parentCode', 'string'], ['richText', 'string'], ['isActive', 'boolean']
    ]
  },
  TEST_EMPLOYEES: {
    entity: 'Employees', fileName: 'BidConnect_Test_Employees.csv', keyFields: ['employeeId'], replaceAllowed: false,
    columns: [
      ['employeeId','requiredString'], ['lanId','string'], ['legalFirstName','string'], ['legalLastName','string'], ['preferredName','string'],
      ['workEmail','string'], ['personalEmail','string'], ['employeeStatus','string'], ['employeeEventReason','string'],
      ['employmentType','string'], ['employeeClass','string'], ['company','string'], ['businessUnit','string'], ['division','string'],
      ['department','string'], ['location_code','string'], ['headquarter_code','string'], ['costCenter','string'], ['supervisor_employeeId','string'],
      ['currentPosition_positionId','string'], ['currentJobCode_code','string'], ['laborAgreementDept','string'], ['personnelArea','string'], ['personnelSubArea','string'], ['promoDemoArea','string'],
      ['payScaleArea','string'], ['payScaleType','string'], ['payScaleGroup','string'], ['payScaleLevel','string'], ['currentShift','string'],
      ['currentWorkSchedule','string'], ['standardWeeklyHours','decimal'], ['hireDate','date'], ['originalHireDate','date'], ['adjustedServiceDate','date'],
      ['escGoldCircle','boolean'], ['careerStage','string'], ['probationStatus','boolean'], ['disciplinaryRestrictionFlag','boolean'],
      ['disciplinaryRestrictionDate','date'], ['recallLayoffStatus','string'], ['rehireEligibility','string'], ['qualificationProfileId','string'],
      ['requiredCertificationFlags','string'], ['licenseExpirationDates','string'], ['medicalFitnessClearanceFlag','boolean'],
      ['previousBidAwardDate','date'], ['topOfRateIndicator','boolean'], ['topOfRateDate','date'], ['tieBreakCode','string'],
      ['union_code','string'], ['bidUnit_code','string'], ['aRights','boolean'], ['isDeleted','boolean'], ['deletedAt','date'], ['deletedBy','string']
    ]
  },
  TEST_POSITIONS: {
    entity: 'Positions', fileName: 'BidConnect_Test_Positions.csv', keyFields: ['positionId'], replaceAllowed: false,
    columns: [
      ['positionId','requiredString'], ['positionTitle','string'], ['postingDescription','string'], ['desiredQualifications','string'],
      ['status','string'], ['effectiveStartDate','date'], ['targetFillDate','date'], ['jobCode_code','string'], ['gasPoolDrugTest','boolean'],
      ['frClothing','boolean'], ['fieldFacing','boolean'], ['transmissionLine','boolean'], ['classALicense','boolean'], ['jobFamily','string'],
      ['jobSubFamily','string'], ['payScaleArea','string'], ['payScaleType','string'], ['payScaleGroup','string'], ['payScaleLevel','string'],
      ['hourlyRateMin','decimal'], ['hourlyRateMax','decimal'], ['company','string'], ['businessUnit','string'], ['division','string'],
      ['department','string'], ['location_code','string'], ['headquarter_code','string'], ['promoDemoArea','string'], ['nerc','boolean'],
      ['costCenter','string'], ['manager_employeeId','string'], ['union_code','string'], ['workSchedule','string'], ['regularTemporary','string'],
      ['fullTimePartTime','string'], ['incumbent_employeeId','string'], ['careerStage','string'], ['isDeleted','boolean'], ['deletedAt','date'], ['deletedBy','string']
    ]
  },
  TEST_REQUISITIONS: {
    entity: 'Requisitions', fileName: 'BidConnect_Test_Requisitions.csv', keyFields: ['ID'], uuidKey: true, replaceAllowed: false,
    columns: [
      ['ID','uuid'], ['requisitionId','requiredString'], ['status','requisitionStatus'], ['approvalStatus','approvalStatus'], ['reason','string'],
      ['reasonForVacancy_code','string'], ['jobCode_code','string'], ['hiringLeader_employeeId','string'], ['laborAgreementDept','string'],
      ['classALicense','boolean'], ['gasPoolDrugTest','boolean'], ['promoDemoArea','string'], ['postingDescription','string'],
      ['desiredQualifications','string'], ['requirements','string'], ['workSchedule','string'], ['bidCode','string'], ['pointOfAssembly','string'],
      ['overDriverVehicleRatio','string'], ['staffingConsultant_employeeId','string'], ['approvedBy_employeeId','string'], ['submittedAt','timestamp'],
      ['approvedAt','timestamp'], ['rejectedAt','timestamp'], ['approvalComments','string'], ['primaryPosition_positionId','string'],
      ['requisitionStatusCode','integer'], ['requisitionStatusReasonCode','string'], ['awardDispositionStatus','integer'],
      ['contractSection','string'], ['howFilled','integer'], ['otherAgreement','string'],
      ['isDeleted','boolean'], ['deletedAt','date'], ['deletedBy','string']
    ]
  },
  TEST_POSTINGS: {
    entity: 'Postings', fileName: 'BidConnect_Test_Postings.csv', keyFields: ['ID'], uuidKey: true, replaceAllowed: false,
    columns: [
      ['ID','uuid'], ['postingId','requiredString'], ['status','optionalPostingStatus'], ['requisition_ID','string'], ['beginDate','date'], ['endDate','date'],
      ['postingOpenDateTime','timestamp'], ['postingCloseDateTime','timestamp'], ['statusDate','timestamp'], ['jobCode_code','string'],
      ['laborAgreementDept','string'], ['postingDescription','string'], ['qualificationsSummary','string'], ['priorityScenario','priorityScenario'],
      ['priorityProcessedAt','timestamp'], ['isDeleted','boolean'], ['deletedAt','date'], ['deletedBy','string']
    ]
  },
  TEST_POSTING_REQUISITIONS: {
    entity: 'PostingRequisitions', fileName: 'BidConnect_Test_Posting_Requisitions.csv', keyFields: ['ID'], uuidKey: true, replaceAllowed: false,
    columns: [
      ['ID','uuid'], ['posting_ID','requiredString'], ['requisition_ID','requiredString'], ['isPrimary','boolean'], ['isDeleted','boolean'],
      ['deletedAt','date'], ['deletedBy','string']
    ]
  },
  TEST_BIDS: {
    entity: 'BidSubmissions', fileName: 'BidConnect_Test_Bids.csv', keyFields: ['ID'], uuidKey: true, replaceAllowed: false,
    columns: [
      ['ID','uuid'], ['bidEventId','requiredString'], ['posting_ID','requiredString'], ['position_positionId','string'], ['employee_employeeId','string'],
      ['submissionDateTime','timestamp'], ['submissionProxy','string'], ['disposition','bidDisposition'], ['aRights','boolean'], ['bidPriority','priorityCode'],
      ['priorityAssignedAt','timestamp'], ['priorityRun_ID','string'], ['priorityRule_ID','string'], ['priorityScenario','priorityScenario'],
      ['priorityStatus','priorityEvalStatus'], ['bidSequence','integer'], ['tieBreakCode','string'], ['resumeFileName','string'],
      ['lastAction_ID','integer'], ['lastActionReason_ID','integer'], ['lastActionDate','timestamp'], ['dmlExp','date'], ['wrExp1','date'], ['wrExp2','date'],
      ['isDeleted','boolean'], ['deletedAt','date'], ['deletedBy','string']
    ]
  },
  EMAIL_MAIN_CONFIG: {
    entity: 'EmailMainConfigurations', fileName: 'BidConnect_Email_Main_Config.csv', keyFields: ['ID'], uuidKey: true,
    columns: [
      ['ID','uuid'], ['emailType','requiredString'], ['variationFactor','string'], ['emailDescription','string'], ['emTo','string'], ['ccRecipients','string'],
      ['bccRecipients','string'], ['responseRecipients','string'], ['subject','string'], ['body','string'], ['attachmentCode','string'],
      ['importance','integer'], ['followUpWait','integer'], ['followUpOn','string'], ['sourceOperatorId','string'],
      ['sourceUpdatedAt','timestamp'], ['sourceId','integer'], ['enabled','boolean']
    ]
  },
  EMAIL_RECIPIENTS: {
    entity: 'EmailRecipientGroups', fileName: 'BidConnect_Email_Recipients.csv', keyFields: ['ID'], uuidKey: true,
    columns: [['ID','uuid'], ['symbolicName','requiredString'], ['emailAddress','requiredString'], ['enabled','boolean']]
  },
  EMAIL_TEXT_BLOCKS: {
    entity: 'EmailTextBlocks', fileName: 'BidConnect_Email_Text_Blocks.csv', keyFields: ['ID'], uuidKey: true,
    columns: [['ID','uuid'], ['symbolicName','requiredString'], ['symbolicText','string'], ['enabled','boolean']]
  },
  EMAIL_VARIABLES: {
    entity: 'EmailTemplateVariables', fileName: 'BidConnect_Email_Variable_Dictionary.csv', keyFields: ['ID'], uuidKey: true,
    columns: [
      ['ID','uuid'], ['canonicalName','requiredString'], ['displayToken','string'], ['aliases','string'], ['resolutionType','string'],
      ['resolverKey','string'], ['description','string'], ['defaultValue','string'], ['enabled','boolean'],
      ['createdAt','timestamp'], ['createdBy','string'], ['modifiedAt','timestamp'], ['modifiedBy','string']
    ]
  },
  EMAIL_ACTION_MAPPING: {
    entity: 'ApplicantActionReasons', fileName: 'BidConnect_Action_Reason_Email_Mapping.csv', keyFields: ['ID'], replaceAllowed: false,
    columns: [
      ['ID','integer'], ['ActionType','integer'], ['ActionRsn','string'], ['ActionRsnDesc','string'], ['DisplayOrder','integer'],
      ['EmailEnabled','boolean'], ['EmailType','string'], ['EmailMode','string'], ['LstUpdOprID','string'], ['LstUpdDt','timestamp']
    ]
  },
  EMAIL_LOGS: {
    entity: 'EmailLogs', fileName: 'BidConnect_Email_Communication_Log.csv', keyFields: ['ID'], uuidKey: true, replaceAllowed: false,
    columns: [
      ['ID','uuid'], ['templateCode','string'], ['status','string'], ['bidId','string'], ['bidEventId','string'], ['actionType','integer'],
      ['actionReasonId','integer'], ['actionReasonCode','string'], ['actionReasonDescription','string'], ['loggedBy','string'], ['loggedAt','timestamp'],
      ['toRecipients','string'], ['ccRecipients','string'], ['bccRecipients','string'], ['subject','string'], ['body','string'], ['contextJson','string'],
      ['errorMessage','string'], ['queuedAt','timestamp'], ['sentAt','timestamp']
    ]
  },
  SOURCE_ACTIONS: { entity: 'ApplicantActions', fileName: 'BidConnect_Source_Actions.csv', keyFields: ['ID'], columns: [['ActionType','integer'],['ActionDesc','string'],['LstUpdOprID','string'],['LstUpdDt','timestamp'],['ID','integer']] },
  SOURCE_ACTION_REASONS: { entity: 'ApplicantActionReasons', fileName: 'BidConnect_Source_Action_Reasons.csv', keyFields: ['ID'], columns: [['ActionType','integer'],['ActionRsn','string'],['ActionRsnDesc','string'],['DisplayOrder','integer'],['AwardDispStat','integer'],['LstUpdOprID','string'],['LstUpdDt','timestamp'],['CommentRequired','string'],['IsFinal','boolean'],['ID','integer']] },
  SOURCE_NEXT_ACTIONS: { entity: 'NextAvailableActions', fileName: 'BidConnect_Source_Next_Available_Actions.csv', keyFields: ['ID'], columns: [['ActionType','string'],['ActionRsn','string'],['DisplayOrder','integer'],['ActionType_Next','integer'],['ActionRsn_Next','string'],['LstUpdOprID','string'],['LstUpdDt','timestamp'],['ID','integer']] },
  SOURCE_REQUISITION_STATUSES: { entity: 'RequisitionStatuses', fileName: 'BidConnect_Source_Requisition_Statuses.csv', keyFields: ['ReqStat'], columns: [['ReqStat','integer'],['ReqStatDesc','requiredString']] },
  SOURCE_REQUISITION_STATUS_REASONS: { entity: 'RequisitionStatusReasons', fileName: 'BidConnect_Source_Requisition_Status_Reasons.csv', keyFields: ['ReqStat','ReqStatReas'], columns: [['ReqStat','integer'],['ReqStatReas','requiredString'],['ReqStatReasDesc','requiredString']] },
  SOURCE_AWARD_DISPOSITIONS: { entity: 'AwardDispositions', fileName: 'BidConnect_Source_Award_Dispositions.csv', keyFields: ['ID'], columns: [['AwardDispStat','integer'],['AwardDispStatDesc','string'],['ReqStat','integer'],['ReqStatReas','string'],['DeriveStartDtInd','string'],['SetURADtInd','string'],['HowFilledCd','string'],['Selectable','string'],['ID','integer'],['LstUpdOprId','string']] },
  SOURCE_NEXT_AWARD_DISPOSITIONS: { entity: 'NextAvailableAwardDispositions', fileName: 'BidConnect_Source_Next_Award_Dispositions.csv', keyFields: ['ID'], columns: [['CurrentStatus','integer'],['NextStatus','integer'],['Selectable','string'],['ID','integer'],['LstUpdOprId','string']] }
};

const BID_DISPOSITIONS = new Set(['Submitted', 'Withdrawn', 'InProcess', 'Awarded', 'Bypassed', 'Declined', 'NotSelected', 'Hold']);
const POSTING_STATUSES = new Set(['Pending', 'Active', 'Closed', 'Cancelled']);

const adminTableKey = (definition, row) => definition.keyFields.map((field) => String(row[field] || '')).join('|');
const adminCsvColumns = (definition) => definition.columns.map(([name]) => name);

const parseAdminCsvValue = (rawValue, type, label) => {
  const raw = String(rawValue ?? '').trim();
  switch (type) {
    case 'uuid':
      if (!raw) return '';
      if (!UUID_PATTERN.test(raw)) throw new Error(`${label} must be a valid UUID.`);
      return raw;
    case 'requiredString':
      if (!raw) throw new Error(`${label} is required.`);
      return raw;
    case 'requiredStringUpper':
      if (!raw) throw new Error(`${label} is required.`);
      return upper(raw);
    case 'stringUpper': return raw ? upper(raw) : null;
    case 'string': return raw || null;
    case 'boolean': return parseCsvBoolean(raw, false, label);
    case 'date': return parseCsvDate(raw, label);
    case 'timestamp': {
      if (!raw) return null;
      const value = new Date(raw);
      if (Number.isNaN(value.getTime())) throw new Error(`${label} must be a valid ISO timestamp.`);
      return value.toISOString();
    }
    case 'decimal':
      if (!raw) return null;
      if (!Number.isFinite(Number(raw))) throw new Error(`${label} must be numeric.`);
      return Number(raw);
    case 'requisitionStatus': {
      const allowed = new Set(['Draft','Submitted','MoreInfoRequested','Approved','Rejected','Open','Closed','Hold','ReleasedURA','Cancelled']);
      if (!allowed.has(raw)) throw new Error(`${label} is not a supported Requisition status.`);
      return raw;
    }
    case 'approvalStatus': {
      const allowed = new Set(['Pending','Approved','Rejected','Draft','Cancelled']);
      if (!allowed.has(raw)) throw new Error(`${label} is not a supported Approval status.`);
      return raw;
    }
    case 'priorityScenario': {
      if (!raw) return null;
      const value = upper(raw);
      if (!SUPPORTED_SCENARIOS.has(value)) throw new Error(`${label} is not a supported priority scenario.`);
      return value;
    }
    case 'priorityEvalStatus': {
      const allowed = new Set(['Pending','Matched','NoMatch','Error','Skipped']);
      if (!raw) return 'Pending';
      if (!allowed.has(raw)) throw new Error(`${label} is not a supported priority status.`);
      return raw;
    }
    case 'integer':
      if (!raw) return null;
      if (!Number.isInteger(Number(raw))) throw new Error(`${label} must be a whole number.`);
      return Number(raw);
    case 'positiveInteger':
      if (!Number.isInteger(Number(raw)) || Number(raw) <= 0) throw new Error(`${label} must be a positive whole number.`);
      return Number(raw);
    case 'priorityCode': {
      const code = upper(raw);
      if (code && !isPriorityCode(code)) throw new Error(`${label} must be 1 to 3 characters: A-Z or 0-9.`);
      return code || null;
    }
    case 'bidDisposition': {
      const value = raw || 'InProcess';
      if (!BID_DISPOSITIONS.has(value)) throw new Error(`${label} is not a supported Bid disposition.`);
      return value;
    }
    case 'optionalBidDisposition':
      if (!raw) return null;
      if (!BID_DISPOSITIONS.has(raw)) throw new Error(`${label} is not a supported Bid disposition.`);
      return raw;
    case 'optionalPostingStatus':
      if (!raw) return null;
      if (!POSTING_STATUSES.has(raw)) throw new Error(`${label} is not a supported Posting status.`);
      return raw;
    default: return raw || null;
  }
};

const parseAdminCsv = (definition, content) => {
  if (Buffer.byteLength(String(content || ''), 'utf8') > 5 * 1024 * 1024) {
    throw new Error('The CSV must not exceed 5 MB.');
  }
  const matrix = parseCsvRows(content);
  if (matrix.length < 1) throw new Error('The CSV is empty.');
  const headers = matrix[0].map((header) => String(header || '').trim());
  const requiredHeaders = adminCsvColumns(definition);
  const missing = requiredHeaders.filter((name) => !headers.includes(name));
  if (missing.length) throw new Error(`The CSV is missing required column(s): ${missing.join(', ')}.`);
  const indexByName = new Map(headers.map((header, index) => [header, index]));
  const keys = new Set();
  return matrix.slice(1).filter((cells) => cells.some((cell) => String(cell || '').trim() !== '')).map((cells, rowOffset) => {
    const rowNumber = rowOffset + 2;
    const row = {};
    definition.columns.forEach(([name, type]) => {
      row[name] = parseAdminCsvValue(cells[indexByName.get(name)], type, `Row ${rowNumber}: ${name}`);
    });
    if (definition.uuidKey && !row.ID) row.ID = cds.utils.uuid();
    const key = adminTableKey(definition, row);
    if (!key || key.split('|').some((part) => !part)) throw new Error(`Row ${rowNumber}: key field(s) are required.`);
    if (keys.has(key)) throw new Error(`Row ${rowNumber}: duplicate key ${key}.`);
    keys.add(key);
    if (row.effectiveFrom && row.effectiveTo && row.effectiveFrom > row.effectiveTo) {
      throw new Error(`Row ${rowNumber}: effectiveFrom must not be after effectiveTo.`);
    }
    if (row.beginDate && row.endDate && row.beginDate > row.endDate) {
      throw new Error(`Row ${rowNumber}: beginDate must not be after endDate.`);
    }
    return row;
  });
};

const adminRowToCsv = (definition, row) => definition.columns.map(([name, type]) => {
  const value = row[name];
  if (type === 'boolean') return value === true ? 'TRUE' : 'FALSE';
  return value === null || value === undefined ? '' : value;
});

const csvEscape = (value) => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const ADMIN_EXPORT_DEFAULT_LIMIT = 5000;
const ADMIN_EXPORT_PAGE_SIZE = 1000;

const readAdminRowsPaged = async (db, entity, maximumRows) => {
  const limit = Number.isFinite(Number(maximumRows)) && Number(maximumRows) > 0
    ? Number(maximumRows)
    : Number.MAX_SAFE_INTEGER;
  const rows = [];
  let offset = 0;

  while (rows.length < limit) {
    const pageSize = Math.min(ADMIN_EXPORT_PAGE_SIZE, limit - rows.length);
    const page = await db.read(entity).limit(pageSize, offset);
    if (!Array.isArray(page) || page.length === 0) break;
    rows.push(...page);
    offset += page.length;
    if (page.length < pageSize) break;
  }

  return rows;
};

const normalizeEmailMainConfigRow = (row) => {
  const normalized = { ...row };
  normalized.emailType = upper(normalized.emailType || '');
  normalized.variationFactor = normalizeVariationFactor(normalized.variationFactor || '');
  if (!normalized.emailType) throw new Error('Email Type is required.');
  return normalized;
};

const validateEmailMainConfigCollection = (rows) => {
  const seen = new Map();
  const normalizedRows = (rows || []).map(normalizeEmailMainConfigRow);
  normalizedRows.forEach((row) => {
    const key = `${upper(row.emailType)}|${variationFactorIdentity(row.variationFactor)}`;
    if (seen.has(key)) {
      const label = row.variationFactor || 'Default - no variation';
      throw new Error(`Duplicate Email Template Config for ${row.emailType} / ${label}. Keep only one row for each Email Type + Variation Factor.`);
    }
    seen.set(key, row.ID || 'NEW');
  });
  return normalizedRows;
};

const validateEmailMainConfigVariationValues = async (db, rows) => {
  const catalog = await getVariationFactorOptions(db);
  const allowed = new Set((catalog && Array.isArray(catalog.values) ? catalog.values : [])
    .map((option) => variationFactorIdentity(option && option.key))
    .filter(Boolean));

  for (const row of rows || []) {
    const variationFactor = normalizeVariationFactor(row && row.variationFactor || '');
    if (!variationFactor) continue;
    if (!allowed.has(variationFactorIdentity(variationFactor))) {
      const error = new Error(`Variation Factor '${variationFactor}' is not a governed value available from the current BidConnect data. Select the Factor and Value from Admin rather than entering a free-text variation.`);
      error.statusCode = 400;
      throw error;
    }
  }
};

const countAdminRows = async (db, entity, definition) => {
  try {
    const countResult = await db.run(
      cds.ql.SELECT.one.from(entity).columns('count(*) as totalRowCount')
    );
    const count = Number(countResult && countResult.totalRowCount);
    if (Number.isFinite(count) && count >= 0) return count;
  } catch (error) {
    // Some remote OData providers do not support aggregate COUNT queries.
    // Fall back to key-only paging so the confirmation dialog can still show
    // the exact persisted row count without relying on the provider's page cap.
  }

  const keyField = definition && definition.keyFields && definition.keyFields[0];
  let total = 0;
  let offset = 0;
  while (true) {
    let query = db.read(entity);
    if (keyField) query = query.columns(keyField);
    const page = await query.limit(ADMIN_EXPORT_PAGE_SIZE, offset);
    if (!Array.isArray(page) || page.length === 0) break;
    total += page.length;
    offset += page.length;
    if (page.length < ADMIN_EXPORT_PAGE_SIZE) break;
  }
  return total;
};

const EMAIL_ACTION_MAPPING_CSV_HEADERS = [
  'MappingID', 'ActionType', 'ActionName', 'ReasonCode', 'ReasonDescription',
  'EmailActive', 'EmailType', 'CommunicationMode'
];

const parseEmailActionMappingCsv = (content) => {
  if (Buffer.byteLength(String(content || ''), 'utf8') > 2 * 1024 * 1024) {
    throw new Error('The Action/Reason mapping CSV must not exceed 2 MB.');
  }
  const matrix = parseCsvRows(content);
  if (matrix.length < 1) throw new Error('The CSV is empty.');
  const headers = matrix[0].map((header) => String(header || '').trim());
  const missing = EMAIL_ACTION_MAPPING_CSV_HEADERS.filter((name) => !headers.includes(name));
  if (missing.length) throw new Error(`The CSV is missing required column(s): ${missing.join(', ')}.`);
  const indexByName = new Map(headers.map((header, index) => [header, index]));
  const seenIds = new Set();
  return matrix.slice(1).filter((cells) => cells.some((cell) => String(cell || '').trim() !== '')).map((cells, rowOffset) => {
    const rowNumber = rowOffset + 2;
    const mappingId = Number(String(cells[indexByName.get('MappingID')] || '').trim());
    const actionType = Number(String(cells[indexByName.get('ActionType')] || '').trim());
    const reasonCode = String(cells[indexByName.get('ReasonCode')] || '').trim();
    const emailActive = parseCsvBoolean(cells[indexByName.get('EmailActive')], false, `Row ${rowNumber}: EmailActive`);
    const emailType = String(cells[indexByName.get('EmailType')] || '').trim();
    const communicationMode = upper(cells[indexByName.get('CommunicationMode')] || 'REVIEW');
    if (!Number.isInteger(mappingId)) throw new Error(`Row ${rowNumber}: MappingID must be a whole number.`);
    if (!Number.isInteger(actionType)) throw new Error(`Row ${rowNumber}: ActionType must be a whole number.`);
    if (!reasonCode) throw new Error(`Row ${rowNumber}: ReasonCode is required.`);
    if (!['REVIEW', 'AUTO'].includes(communicationMode)) throw new Error(`Row ${rowNumber}: CommunicationMode must be REVIEW or AUTO.`);
    if (emailActive && !emailType) throw new Error(`Row ${rowNumber}: EmailType is required when EmailActive is TRUE.`);
    if (seenIds.has(mappingId)) throw new Error(`Row ${rowNumber}: duplicate MappingID ${mappingId}.`);
    seenIds.add(mappingId);
    return { mappingId, actionType, reasonCode, emailActive, emailType, communicationMode };
  });
};

const parseCsvRows = (content) => {
  const text = String(content || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        value += character;
      }
      continue;
    }
    if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      row.push(value);
      value = '';
    } else if (character === '\n') {
      row.push(value.replace(/\r$/, ''));
      if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
      row = [];
      value = '';
    } else {
      value += character;
    }
  }
  if (quoted) throw new Error('The CSV contains an unterminated quoted value.');
  row.push(value.replace(/\r$/, ''));
  if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
  return rows;
};

const parseCsvBoolean = (value, defaultValue, label) => {
  const normalized = upper(value);
  if (!normalized) return Boolean(defaultValue);
  if (['TRUE', 'YES', 'Y', 'X', '1'].includes(normalized)) return true;
  if (['FALSE', 'NO', 'N', '0'].includes(normalized)) return false;
  throw new Error(`${label} must be TRUE or FALSE.`);
};

const parseCsvDate = (value, label) => {
  const normalized = stringValue(value);
  if (!normalized) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw new Error(`${label} must use YYYY-MM-DD.`);
  }
  const parsed = new Date(`${normalized}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== normalized) {
    throw new Error(`${label} must be a valid calendar date.`);
  }
  return normalized;
};

const parseRuleCsv = (content, scenario) => {
  if (Buffer.byteLength(String(content || ''), 'utf8') > 2 * 1024 * 1024) {
    throw new Error('The rule CSV must not exceed 2 MB.');
  }
  const matrix = parseCsvRows(content);
  if (matrix.length < 2) throw new Error('The CSV must contain a header and at least one rule row.');
  const headers = matrix[0].map((header) => String(header || '').trim());
  const missing = RULE_CSV_COLUMN_NAMES.filter((name) => !headers.includes(name));
  if (missing.length) {
    throw new Error(`The CSV is missing required column(s): ${missing.join(', ')}.`);
  }
  const headerIndex = new Map(headers.map((header, index) => [header, index]));
  const ids = new Set();
  const sequences = new Set();
  const rules = matrix.slice(1).map((cells, rowOffset) => {
    const rowNumber = rowOffset + 2;
    const rule = {};
    for (const column of RULE_CSV_COLUMNS) {
      const raw = String(cells[headerIndex.get(column.name)] ?? '').trim();
      switch (column.type) {
        case 'uuid':
          if (raw && !UUID_PATTERN.test(raw)) throw new Error(`Row ${rowNumber}: ID is not a valid UUID.`);
          rule[column.name] = raw || cds.utils.uuid();
          break;
        case 'scenario': {
          const value = upper(raw || scenario);
          if (value !== scenario) throw new Error(`Row ${rowNumber}: ruleSet_scenario must be ${scenario}.`);
          rule[column.name] = scenario;
          break;
        }
        case 'positiveInteger': {
          const number = Number(raw);
          if (!Number.isInteger(number) || number <= 0) throw new Error(`Row ${rowNumber}: sequence must be a positive whole number.`);
          rule[column.name] = number;
          break;
        }
        case 'nonNegativeInteger': {
          if (!raw) {
            rule[column.name] = null;
            break;
          }
          const number = Number(raw);
          if (!Number.isInteger(number) || number < 0) throw new Error(`Row ${rowNumber}: ${column.name} must be zero or a positive whole number.`);
          rule[column.name] = number;
          break;
        }
        case 'boolean':
          rule[column.name] = parseCsvBoolean(raw, column.defaultValue, `Row ${rowNumber}: ${column.name}`);
          break;
        case 'prioritySource': {
          const value = upper(raw || 'FIXED');
          if (!ADMIN_PRIORITY_SOURCES.has(value)) throw new Error(`Row ${rowNumber}: unsupported prioritySource ${value}.`);
          rule[column.name] = value;
          break;
        }
        case 'comparisonOperator': {
          const value = upper(raw || column.defaultValue || 'EQUALS');
          if (!SUPPORTED_COMPARISON_OPERATORS.has(value)) {
            throw new Error(`Row ${rowNumber}: ${column.name} must be EQUALS, NOT_EQUALS, BEGINS_WITH, or CONTAINS.`);
          }
          rule[column.name] = value;
          break;
        }
        case 'priorityCode': {
          const value = upper(raw);
          if (value && !isPriorityCode(value)) throw new Error(`Row ${rowNumber}: priorityCode must be 1 to 3 characters A-Z or 0-9.`);
          rule[column.name] = value || null;
          break;
        }
        case 'date':
          rule[column.name] = parseCsvDate(raw, `Row ${rowNumber}: ${column.name}`);
          break;
        case 'stringUpper':
          rule[column.name] = upper(raw) || null;
          break;
        default:
          rule[column.name] = raw || null;
      }
    }
    if (ids.has(rule.ID)) throw new Error(`Row ${rowNumber}: duplicate ID ${rule.ID}.`);
    if (sequences.has(rule.sequence)) throw new Error(`Row ${rowNumber}: duplicate sequence ${rule.sequence}.`);
    ids.add(rule.ID);
    sequences.add(rule.sequence);
    if (rule.prioritySource === 'FIXED' && !isPriorityCode(rule.priorityCode)) {
      throw new Error(`Row ${rowNumber}: FIXED prioritySource requires a 1-to-3-character priorityCode.`);
    }
    if (rule.effectiveFrom && rule.effectiveTo && rule.effectiveFrom > rule.effectiveTo) {
      throw new Error(`Row ${rowNumber}: effectiveFrom must not be after effectiveTo.`);
    }
    RULE_CHECK_DEFINITIONS.forEach((definition) => {
      if (definition.operator && !SUPPORTED_COMPARISON_OPERATORS.has(rule[definition.operator] || 'EQUALS')) {
        throw new Error(`Row ${rowNumber}: ${definition.label} has an unsupported comparison operator.`);
      }
      if (definition.requiresValue !== false && rule[definition.flag] && stringValue(rule[definition.value]) === '') {
        throw new Error(`Row ${rowNumber}: ${definition.label} is active but its check value is blank.`);
      }
    });
    rule.demotionClaimedCheck = rule.demotionClaimedCheckActive ? 'YES' : null;
    return rule;
  });
  return rules;
};

const ruleToCsv = (rule) => RULE_CSV_COLUMNS.map((column) => {
  const value = rule[column.name];
  if (column.type === 'boolean') return value === true ? 'TRUE' : 'FALSE';
  return value === null || value === undefined ? '' : value;
});

const writableRulePayload = (rule) => Object.fromEntries(
  RULE_WRITABLE_FIELDS.map((name) => [name, rule[name] === undefined ? null : rule[name]])
);

const storedRule = (row) => ({
  ID: row.ID,
  ruleSet_scenario: row.ruleSet_scenario,
  ...writableRulePayload(row),
  createdAt: row.createdAt || null,
  createdBy: row.createdBy || '',
  modifiedAt: row.modifiedAt || null,
  modifiedBy: row.modifiedBy || '',
  lastChangedAt: row.lastChangedAt || row.modifiedAt || null,
  lastChangedBy: row.lastChangedBy || row.modifiedBy || ''
});


const RULE_ARCHIVE_FORMAT = 'BIDCONNECT_RULE_ARCHIVE_V1';
const archiveRuleSet = (row) => ({
  scenario: row.scenario,
  description: row.description || '',
  version: row.version || '',
  effectiveFrom: row.effectiveFrom || null,
  effectiveTo: row.effectiveTo || null,
  isActive: row.isActive !== false,
  modifiedAt: row.modifiedAt || null,
  modifiedBy: row.modifiedBy || ''
});

const validateCommitRows = (scenario, ruleSet, rules) => {
  if (!ruleSet) {
    throw Object.assign(new Error(`No rule set exists for ${scenario}.`), { statusCode: 409 });
  }
  const seen = new Set();
  for (const rule of rules) {
    const sequence = Number(rule.sequence);
    if (!Number.isInteger(sequence) || sequence <= 0) {
      throw Object.assign(new Error(`Rule ${rule.description || rule.ID} has an invalid sequence.`), { statusCode: 409 });
    }
    if (seen.has(sequence)) {
      throw Object.assign(new Error(`Rule sequence ${sequence} is duplicated in ${scenario}.`), { statusCode: 409 });
    }
    seen.add(sequence);
    if (rule.effectiveFrom && rule.effectiveTo && rule.effectiveFrom > rule.effectiveTo) {
      throw Object.assign(new Error(`Rule ${sequence} has Start Date after End Date.`), { statusCode: 409 });
    }
    if (rule.isActive !== false && upper(rule.prioritySource || 'FIXED') === 'FIXED' && !isPriorityCode(rule.priorityCode)) {
      throw Object.assign(new Error(`Active fixed-priority Rule ${sequence} requires a 1-to-3-character Priority Code.`), { statusCode: 409 });
    }
    if (rule.lopRelationshipCheckActive &&
        !ALLOWED_LOP_RELATIONSHIP_CHECKS.has(normalizeLopRelationshipCriterion(rule.lopRelationshipCheck))) {
      throw Object.assign(new Error(`Rule ${sequence} has an invalid LOP Relationship selection.`), { statusCode: 409 });
    }
    if (rule.headquartersAreaCheckActive &&
        !ALLOWED_HEADQUARTER_AREA_CHECKS.has(normalizeHeadquarterAreaCheck(rule.headquartersAreaCheck))) {
      throw Object.assign(new Error(`Rule ${sequence} has an invalid Headquarter Area selection.`), { statusCode: 409 });
    }
  }
};

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

const captureWorkingRuleConfiguration = async (db, actor = 'BIDCONNECT_ADMIN') => {
  const { BidPriorityRuleSets, BidPriorityRules } = db.entities;
  const [ruleSetRows, ruleRows] = await Promise.all([
    db.read(BidPriorityRuleSets),
    db.read(BidPriorityRules).orderBy('ruleSet_scenario asc', 'sequence asc')
  ]);
  const ruleSetsByScenario = {};
  const rulesByScenario = {};
  for (const scenario of Array.from(SUPPORTED_SCENARIOS).sort()) {
    const ruleSet = (ruleSetRows || []).find((row) => row.scenario === scenario) || null;
    if (ruleSet) ruleSetsByScenario[scenario] = archiveRuleSet(ruleSet);
    rulesByScenario[scenario] = (ruleRows || [])
      .filter((row) => row.ruleSet_scenario === scenario)
      .sort((left, right) => Number(left.sequence || 0) - Number(right.sequence || 0))
      .map(storedRule);
  }
  const capturedAt = new Date().toISOString();
  const snapshot = {
    archiveFormat: RULE_ARCHIVE_FORMAT,
    snapshotPurpose: 'RULE_EDIT_BASELINE',
    capturedAt,
    capturedBy: actor,
    ruleSetsByScenario,
    rulesByScenario
  };
  return {
    capturedAt,
    ruleCount: Object.values(rulesByScenario).reduce((count, rows) => count + rows.length, 0),
    snapshotJson: JSON.stringify(snapshot)
  };
};

const restoreWorkingRuleConfiguration = async (db, snapshotJson) => {
  let snapshot;
  try {
    snapshot = JSON.parse(String(snapshotJson || ''));
  } catch (error) {
    throw Object.assign(new Error('The Rule edit baseline is not valid JSON.'), { statusCode: 400 });
  }
  if (!snapshot || snapshot.archiveFormat !== RULE_ARCHIVE_FORMAT ||
      !snapshot.ruleSetsByScenario || !snapshot.rulesByScenario) {
    throw Object.assign(new Error('The Rule edit baseline is missing required configuration data.'), { statusCode: 400 });
  }

  const { BidPriorityRuleSets, BidPriorityRules } = db.entities;
  let restoredRuleCount = 0;
  for (const scenario of Array.from(SUPPORTED_SCENARIOS).sort()) {
    const sourceRuleSet = snapshot.ruleSetsByScenario[scenario];
    const sourceRules = Array.isArray(snapshot.rulesByScenario[scenario])
      ? snapshot.rulesByScenario[scenario]
      : [];
    if (!sourceRuleSet) {
      throw Object.assign(new Error(`The Rule edit baseline does not contain ${scenario}.`), { statusCode: 400 });
    }

    const ruleSetPayload = {
      description: sourceRuleSet.description || '',
      version: sourceRuleSet.version || '',
      effectiveFrom: sourceRuleSet.effectiveFrom || null,
      effectiveTo: sourceRuleSet.effectiveTo || null,
      isActive: sourceRuleSet.isActive !== false
    };
    const existingRuleSet = await one(db.read(BidPriorityRuleSets).where({ scenario }));
    if (existingRuleSet) {
      await db.update(BidPriorityRuleSets).set(ruleSetPayload).where({ scenario });
    } else {
      await db.create(BidPriorityRuleSets).entries({ scenario, ...ruleSetPayload });
    }

    const currentRows = await db.read(BidPriorityRules)
      .where({ ruleSet_scenario: scenario })
      .orderBy('sequence asc');
    const currentById = new Map((currentRows || []).map((row) => [row.ID, row]));
    const baselineIds = new Set(sourceRules.map((row) => row.ID));
    const maximumSequence = (currentRows || []).reduce(
      (maximum, row) => Math.max(maximum, Number(row.sequence || 0)),
      0
    );
    const temporaryBase = maximumSequence + 1000000;

    for (let index = 0; index < (currentRows || []).length; index += 1) {
      await db.update(BidPriorityRules)
        .set({ sequence: temporaryBase + ((index + 1) * 10) })
        .where({ ID: currentRows[index].ID });
    }

    for (const sourceRule of sourceRules) {
      if (!sourceRule.ID) {
        throw Object.assign(new Error(`The ${scenario} Rule edit baseline contains a Rule without an ID.`), { statusCode: 400 });
      }
      const payload = {
        ruleSet_scenario: scenario,
        ...writableRulePayload(sourceRule),
        lastChangedAt: sourceRule.lastChangedAt || sourceRule.modifiedAt || null,
        lastChangedBy: sourceRule.lastChangedBy || sourceRule.modifiedBy || ''
      };
      if (currentById.has(sourceRule.ID)) {
        await db.update(BidPriorityRules).set(payload).where({ ID: sourceRule.ID });
      } else {
        await db.create(BidPriorityRules).entries({ ID: sourceRule.ID, ...payload });
      }
      restoredRuleCount += 1;
    }

    for (const current of currentRows || []) {
      if (!baselineIds.has(current.ID)) {
        await db.delete(BidPriorityRules).where({ ID: current.ID });
      }
    }
  }

  return { restoredRuleCount };
};


module.exports = cds.service.impl(async function() {
  const db = await getDb();
  // NOTE: normalizeStoredRuleChoiceValues is intentionally NOT run at startup.
  // It is a one-time data-repair migration; write-time validation
  // (validateRulePayload) keeps new/updated rules consistent, and the routine
  // still runs on-demand during commitPriorityRuleSet to guarantee the
  // immutable rule archive is clean. Running it on every boot caused redundant
  // full-table scans/updates and concurrent writes across instances during
  // rolling restarts.

  // UI-130: keep the configurable Bid Action -> Award Disposition ->
  // Requisition Status chain referentially safe. Runtime behavior remains
  // configuration-driven; these helpers prevent new dangling references while
  // leaving historical source rows untouched for explicit business cleanup.
  const rowById = async (entity, id) => {
    if (!entity || id === undefined || id === null || id === '') return null;
    return one(db.read(entity).where({ ID: Number(id) }));
  };
  const effectiveValue = (data, existing, field) =>
    data[field] !== undefined ? data[field] : existing && existing[field];
  const hasValue = (value) => value !== undefined && value !== null && String(value).trim() !== '';

  const validateActionReasonChainReference = async (data, existing = null) => {
    const actionType = Number(effectiveValue(data, existing, 'ActionType'));
    const reasonCode = String(effectiveValue(data, existing, 'ActionRsn') || '').trim();
    if (!Number.isFinite(actionType)) return 'Action Type is required for an Action Reason.';
    if (!reasonCode) return 'Action Reason code is required.';
    const action = await one(db.read(db.entities.ApplicantActions).where({ ActionType: actionType }));
    if (!action) return `Action Reason ${actionType}/${reasonCode} references Action Type ${actionType}, which is not configured.`;

    const awardRaw = effectiveValue(data, existing, 'AwardDispStat');
    if (hasValue(awardRaw)) {
      const awardStatus = Number(awardRaw);
      if (!Number.isFinite(awardStatus)) return `Action Reason ${actionType}/${reasonCode} has an invalid Award Disposition.`;
      const award = await one(db.read(db.entities.AwardDispositions).where({ AwardDispStat: awardStatus }));
      if (!award) return `Action Reason ${actionType}/${reasonCode} references Award Disposition ${awardStatus}, which is not configured.`;
    }
    return null;
  };

  const validateNextActionChainReference = async (data, existing = null) => {
    const currentAction = String(effectiveValue(data, existing, 'ActionType') || '').trim();
    const currentReason = String(effectiveValue(data, existing, 'ActionRsn') || '').trim();
    const nextActionRaw = effectiveValue(data, existing, 'ActionType_Next');
    const nextReason = String(effectiveValue(data, existing, 'ActionRsn_Next') || '').trim();

    if (!currentAction || !currentReason) return 'Current Action and Current Reason are required in Next Available Actions.';
    if (currentAction === '*' && currentReason !== '*') return 'A wildcard Current Action must also use wildcard Current Reason (*).';
    if (currentAction !== '*') {
      const currentActionType = Number(currentAction);
      if (!Number.isFinite(currentActionType)) return `Current Action ${currentAction} is invalid.`;
      const action = await one(db.read(db.entities.ApplicantActions).where({ ActionType: currentActionType }));
      if (!action) return `Current Action ${currentActionType} is not configured.`;
      if (currentReason !== '*') {
        const reason = await one(db.read(db.entities.ApplicantActionReasons).where({ ActionType: currentActionType, ActionRsn: currentReason }));
        if (!reason) return `Current Action/Reason ${currentActionType}/${currentReason} is not configured.`;
      }
    }

    const nextAction = Number(nextActionRaw);
    if (!Number.isFinite(nextAction) || !nextReason) return 'Next Action and Next Reason are required in Next Available Actions.';
    const nextPair = await one(db.read(db.entities.ApplicantActionReasons).where({ ActionType: nextAction, ActionRsn: nextReason }));
    if (!nextPair) return `Next Action/Reason ${nextAction}/${nextReason} is not configured in Source Action Reasons.`;
    return null;
  };

  const validateNextAwardChainReference = async (data, existing = null) => {
    const current = Number(effectiveValue(data, existing, 'CurrentStatus'));
    const next = Number(effectiveValue(data, existing, 'NextStatus'));
    if (!Number.isFinite(current) || !Number.isFinite(next)) return 'Current Status and Next Status are required in Next Available Award Dispositions.';
    const [currentRow, nextRow] = await Promise.all([
      one(db.read(db.entities.AwardDispositions).where({ AwardDispStat: current })),
      one(db.read(db.entities.AwardDispositions).where({ AwardDispStat: next }))
    ]);
    if (!currentRow) return `Current Award Disposition ${current} is not configured.`;
    if (!nextRow) return `Next Award Disposition ${next} is not configured.`;
    const selectable = String(effectiveValue(data, existing, 'Selectable') || '').trim().toUpperCase();
    if (selectable && !['Y', 'N'].includes(selectable)) return 'Next Available Award Disposition Selectable must be Y or N.';
    return null;
  };

  this.before(['CREATE', 'UPDATE'], 'BidPriorityRules', (req) => {
    validateRulePayload(req);
    req.data.lastChangedAt = new Date().toISOString();
    req.data.lastChangedBy = stringValue(req.user && req.user.id) || 'BIDCONNECT_ADMIN';
  });

  this.before(['CREATE', 'UPDATE'], 'BidPriorityRuleSets', (req) => {
    if (req.data.scenario !== undefined) {
      req.data.scenario = upper(req.data.scenario);
      if (!SUPPORTED_SCENARIOS.has(req.data.scenario)) {
        req.error(400, `Scenario must be one of ${Array.from(SUPPORTED_SCENARIOS).join(', ')}.`);
      }
    }
  });

  this.before(['CREATE', 'UPDATE'], 'HeadquarterBidRights', (req) => {
    validateOptionalPriorityCode(req, 'bidRightsCode', 'Bid Rights Code');
    stampReferenceRow(req);
  });

  this.before(['CREATE', 'UPDATE'], 'JobLOPs', (req) => {
    validateOptionalPriorityCode(req, 'bidPriorityOverride', 'LOP Priority Override');
    if (req.data.direction !== undefined) req.data.direction = upper(req.data.direction);
    stampReferenceRow(req);
  });


  this.before(
    ['CREATE', 'UPDATE', 'DELETE'],
    ['BidPriorityRuns', 'BidPriorityEvaluations', 'EmployeeSnapshots', 'EmailLogs', 'BidPriorityRuleArchives'],
    (req) => {
      const shortName = entityShortName(req.target);
      req.error(405, `${shortName} is audit data and is read-only in BidConnect Admin.`);
    }
  );

  this.before(['CREATE', 'UPDATE'], 'ApplicantActionReasons', async (req) => {
    const requestId = req.data.ID !== undefined ? req.data.ID : req.params && req.params[0] && req.params[0].ID;
    const existing = req.event === 'UPDATE' ? await rowById(db.entities.ApplicantActionReasons, requestId) : null;
    const referenceChanged = req.event === 'CREATE' || ['ActionType', 'ActionRsn', 'AwardDispStat'].some((field) => req.data[field] !== undefined);
    if (referenceChanged) {
      const message = await validateActionReasonChainReference(req.data, existing);
      if (message) return req.error(400, message);
    }
    if (req.data.IsFinal !== undefined) req.data.IsFinal = normalizeBoolean(req.data.IsFinal);
  });

  this.before(['CREATE', 'UPDATE'], 'NextAvailableActions', async (req) => {
    const requestId = req.data.ID !== undefined ? req.data.ID : req.params && req.params[0] && req.params[0].ID;
    const existing = req.event === 'UPDATE' ? await rowById(db.entities.NextAvailableActions, requestId) : null;
    const referenceChanged = req.event === 'CREATE' || ['ActionType', 'ActionRsn', 'ActionType_Next', 'ActionRsn_Next'].some((field) => req.data[field] !== undefined);
    if (referenceChanged) {
      const message = await validateNextActionChainReference(req.data, existing);
      if (message) return req.error(400, message);
    }
  });

  this.before(['CREATE', 'UPDATE'], 'NextAvailableAwardDispositions', async (req) => {
    const requestId = req.data.ID !== undefined ? req.data.ID : req.params && req.params[0] && req.params[0].ID;
    const existing = req.event === 'UPDATE' ? await rowById(db.entities.NextAvailableAwardDispositions, requestId) : null;
    const referenceChanged = req.event === 'CREATE' || ['CurrentStatus', 'NextStatus', 'Selectable'].some((field) => req.data[field] !== undefined);
    if (referenceChanged) {
      const message = await validateNextAwardChainReference(req.data, existing);
      if (message) return req.error(400, message);
    }
    if (req.data.Selectable !== undefined) req.data.Selectable = String(req.data.Selectable || '').trim().toUpperCase();
  });

  this.before('DELETE', 'ApplicantActions', async (req) => {
    const existing = await rowById(db.entities.ApplicantActions, req.params && req.params[0] && req.params[0].ID);
    if (!existing) return;
    const dependent = await one(db.read(db.entities.ApplicantActionReasons).where({ ActionType: Number(existing.ActionType) }));
    if (dependent) return req.error(409, `Action Type ${existing.ActionType} cannot be deleted while Action Reasons reference it.`);
  });

  this.before('DELETE', 'ApplicantActionReasons', async (req) => {
    const existing = await rowById(db.entities.ApplicantActionReasons, req.params && req.params[0] && req.params[0].ID);
    if (!existing) return;
    const actionType = String(existing.ActionType);
    const reason = String(existing.ActionRsn || '').trim();
    const references = await db.read(db.entities.NextAvailableActions);
    const dependent = (references || []).some((row) =>
      (String(row.ActionType || '').trim() === actionType && String(row.ActionRsn || '').trim() === reason) ||
      (String(row.ActionType_Next || '').trim() === actionType && String(row.ActionRsn_Next || '').trim() === reason)
    );
    if (dependent) return req.error(409, `Action Reason ${actionType}/${reason} cannot be deleted while Next Available Actions reference it.`);
  });

  this.before('DELETE', 'AwardDispositions', async (req) => {
    const existing = await rowById(db.entities.AwardDispositions, req.params && req.params[0] && req.params[0].ID);
    if (!existing) return;
    const status = Number(existing.AwardDispStat);
    const [reasonRef, transitionRows] = await Promise.all([
      one(db.read(db.entities.ApplicantActionReasons).where({ AwardDispStat: status })),
      db.read(db.entities.NextAvailableAwardDispositions)
    ]);
    const transitionRef = (transitionRows || []).some((row) => Number(row.CurrentStatus) === status || Number(row.NextStatus) === status);
    if (reasonRef || transitionRef) return req.error(409, `Award Disposition ${status} cannot be deleted while Action Reasons or Next Available Award Dispositions reference it.`);
  });

  this.before('DELETE', 'RequisitionStatuses', async (req) => {
    const reqStatRaw = req.params && req.params[0] && req.params[0].ReqStat;
    const reqStat = Number(reqStatRaw);
    if (!Number.isFinite(reqStat)) return;
    const [reasonRef, awardRef] = await Promise.all([
      one(db.read(db.entities.RequisitionStatusReasons).where({ ReqStat: reqStat })),
      one(db.read(db.entities.AwardDispositions).where({ ReqStat: reqStat }))
    ]);
    if (reasonRef || awardRef) return req.error(409, `Requisition Status ${reqStat} cannot be deleted while Status Reasons or Award Dispositions reference it.`);
  });

  this.before('DELETE', 'RequisitionStatusReasons', async (req) => {
    const params = req.params && req.params[0] || {};
    const reqStat = Number(params.ReqStat);
    const reason = String(params.ReqStatReas || '').trim();
    if (!Number.isFinite(reqStat) || !reason) return;
    const awardRef = await one(db.read(db.entities.AwardDispositions).where({ ReqStat: reqStat, ReqStatReas: reason }));
    if (awardRef) return req.error(409, `Requisition Status Reason ${reqStat}/${reason} cannot be deleted while an Award Disposition references it.`);
  });

  this.before(['CREATE', 'UPDATE'], 'RequisitionStatusReasons', async (req) => {
    const reqStat = req.data.ReqStat !== undefined
      ? Number(req.data.ReqStat)
      : Number(req.params && req.params[0] && req.params[0].ReqStat);
    if (!Number.isFinite(reqStat)) return req.error(400, 'Requisition Status is required for a Requisition Status Reason.');
    const status = await one(db.read(db.entities.RequisitionStatuses).where({ ReqStat: reqStat }));
    if (!status) return req.error(400, `Requisition Status ${reqStat} does not exist in the Requisition Status configuration.`);
    if (req.data.ReqStat !== undefined) req.data.ReqStat = reqStat;
    if (req.data.ReqStatReas !== undefined) req.data.ReqStatReas = String(req.data.ReqStatReas || '').trim();
  });

  this.before(['CREATE', 'UPDATE'], 'AwardDispositions', async (req) => {
    const requestId = req.data.ID !== undefined
      ? req.data.ID
      : req.params && req.params[0] && req.params[0].ID;
    const existing = req.event === 'UPDATE' && requestId !== undefined
      ? await one(db.read(db.entities.AwardDispositions).where({ ID: requestId }))
      : null;
    const reqStatRaw = req.data.ReqStat !== undefined ? req.data.ReqStat : existing && existing.ReqStat;
    const reqStatReasRaw = req.data.ReqStatReas !== undefined ? req.data.ReqStatReas : existing && existing.ReqStatReas;
    const hasStatus = reqStatRaw !== undefined && reqStatRaw !== null && String(reqStatRaw).trim() !== '';
    const hasReason = reqStatReasRaw !== undefined && reqStatReasRaw !== null && String(reqStatReasRaw).trim() !== '';
    if (hasStatus !== hasReason) {
      return req.error(400, 'Award Disposition must maintain Requisition Status and Requisition Status Reason together.');
    }
    if (!hasStatus) return;
    const reqStat = Number(reqStatRaw);
    const reqStatReas = String(reqStatReasRaw).trim();
    const status = await one(db.read(db.entities.RequisitionStatuses).where({ ReqStat: reqStat }));
    if (!status) return req.error(400, `Requisition Status ${reqStatRaw} does not exist in the Requisition Status configuration.`);
    const reason = await one(db.read(db.entities.RequisitionStatusReasons).where({ ReqStat: reqStat, ReqStatReas: reqStatReas }));
    if (!reason) return req.error(400, `Requisition Status Reason ${reqStat}/${reqStatReas} does not exist in the Requisition Status Reason configuration.`);
    if (req.data.ReqStat !== undefined) req.data.ReqStat = reqStat;
    if (req.data.ReqStatReas !== undefined) req.data.ReqStatReas = reqStatReas;
  });

  // Posting End Date is the business-facing source of truth. Keep the derived
  // close timestamp aligned when test-data maintenance changes endDate without
  // explicitly maintaining postingCloseDateTime.
  this.before(['CREATE', 'UPDATE'], 'Postings', (req) => {
    if (req.data.endDate === undefined || req.data.endDate === null || req.data.endDate === '') return;
    if (req.data.postingCloseDateTime === undefined || req.data.postingCloseDateTime === null || req.data.postingCloseDateTime === '') {
      req.data.postingCloseDateTime = `${String(req.data.endDate).slice(0, 10)}T17:00:00Z`;
    }
  });

  this.before(['CREATE', 'UPDATE'], 'EmailMainConfigurations', async (req) => {
    const entity = db.entities.EmailMainConfigurations;
    const requestId = req.data.ID || (req.params && req.params[0] && req.params[0].ID) || null;
    const existing = req.event === 'UPDATE' && requestId
      ? await one(db.read(entity).where({ ID: requestId }))
      : null;
    const emailType = upper(req.data.emailType !== undefined ? req.data.emailType : existing && existing.emailType || '');
    let variationFactor;
    try {
      variationFactor = normalizeVariationFactor(req.data.variationFactor !== undefined
        ? req.data.variationFactor
        : existing && existing.variationFactor || '');
    } catch (error) {
      return req.error(error.statusCode || 400, error.message);
    }
    if (!emailType) return req.error(400, 'Email Type is required.');
    req.data.emailType = emailType;
    req.data.variationFactor = variationFactor;

    try {
      await validateEmailMainConfigVariationValues(db, [{ variationFactor }]);
    } catch (error) {
      return req.error(error.statusCode || 400, error.message);
    }

    const sameTypeRows = await db.read(entity).where({ emailType }).limit(1000);
    const variationIdentity = variationFactorIdentity(variationFactor);
    const conflict = (sameTypeRows || []).find((row) =>
      String(row.ID || '') !== String(requestId || '') &&
      variationFactorIdentity(row.variationFactor) === variationIdentity
    );
    if (conflict) {
      return req.error(409, `Email Type ${emailType} already has a template for this Variation Factor. Use a different variation or edit the existing row.`);
    }
  });

  this.on('getEmailVariationFactorOptions', async (req) => {
    try {
      return JSON.stringify(await getVariationFactorOptions(db));
    } catch (error) {
      console.error('[AdminService] getEmailVariationFactorOptions failed:', error);
      return req.error(error.statusCode || 500, `Variation Factor options could not be loaded: ${error.message}`);
    }
  });

  this.on(['READ', 'CREATE', 'UPDATE', 'DELETE'], '*', async (req, next) => {
    const shortName = entityShortName(req.target);
    if (!WRITABLE_ENTITY_NAMES.has(shortName) && !READ_ONLY_ENTITY_NAMES.has(shortName)) {
      return next();
    }
    try {
      return await db.run(req.query);
    } catch (error) {
      console.error(`[AdminService] ${req.event} ${shortName} failed:`, error);
      return req.error(error.statusCode || 500, `Administrative operation failed: ${error.message}`);
    }
  });

  this.on('createBidCode', async (req) => {
    const { BidCodes } = db.entities;
    const startDate = stringValue(req.data.StartDt) || new Date().toISOString().slice(0, 10);
    const endDate = stringValue(req.data.EndDt) || '9999-12-31';
    const shortDescription = stringValue(req.data.ShortDesc);
    if (!shortDescription) return req.error(400, 'Short Description is required.');
    if (shortDescription.length > 16) return req.error(400, 'Short Description must not exceed 16 characters.');
    if (startDate > endDate) return req.error(400, 'Start Date must not be after End Date.');

    const payload = {
      StartDt: startDate,
      EndDt: endDate,
      ShortDesc: shortDescription,
      LongDesc: stringValue(req.data.LongDesc) || null,
      JobId: req.data.JobId === null || req.data.JobId === undefined || req.data.JobId === '' ? null : Number(req.data.JobId),
      BidGrpCd: stringValue(req.data.BidGrpCd) || null,
      HdqtrsCd: req.data.HdqtrsCd === null || req.data.HdqtrsCd === undefined || req.data.HdqtrsCd === '' ? null : Number(req.data.HdqtrsCd),
      ContractDeptId: req.data.ContractDeptId === null || req.data.ContractDeptId === undefined || req.data.ContractDeptId === '' ? null : Number(req.data.ContractDeptId),
      FullPartTimeCd: stringValue(req.data.FullPartTimeCd) || null,
      WorkSchedGrpJB: stringValue(req.data.WorkSchedGrpJB) || null,
      ShiftCd: stringValue(req.data.ShiftCd) || null,
      JobVacMsg: stringValue(req.data.JobVacMsg) || null,
      LstUpdOprID: (stringValue(req.user && req.user.id) || 'BIDCONNECT').slice(0, 13),
      LstUpdDt: new Date().toISOString()
    };

    try {
      const created = await db.create(BidCodes).entries(payload);
      const createdRow = Array.isArray(created) ? created[0] : created;
      const generatedBidCodeId = createdRow && createdRow.BidCodeId !== undefined
        ? createdRow.BidCodeId
        : payload.BidCodeId;
      const generatedSourceId = createdRow && createdRow.ID !== undefined
        ? createdRow.ID
        : payload.ID;
      const persistedRow = generatedBidCodeId !== undefined && generatedBidCodeId !== null
        ? await one(db.read(BidCodes).where({ BidCodeId: Number(generatedBidCodeId) }))
        : (generatedSourceId !== undefined && generatedSourceId !== null
          ? await one(db.read(BidCodes).where({ ID: Number(generatedSourceId) }))
          : null);
      return persistedRow || createdRow;
    } catch (error) {
      console.error('[AdminService] createBidCode failed:', error);
      return req.error(error.statusCode || 500, `Bid Code could not be created: ${error.message}`);
    }
  });

  this.on('movePriorityRule', async (req) => {
    const ruleId = stringValue(req.data.ruleId);
    const direction = upper(req.data.direction);
    if (!ruleId) return req.error(400, 'ruleId is required.');
    if (!['UP', 'DOWN'].includes(direction)) return req.error(400, 'direction must be UP or DOWN.');

    const { BidPriorityRules } = db.entities;
    const current = await one(db.read(BidPriorityRules).where({ ID: ruleId }));
    if (!current) return req.error(404, 'Priority rule not found.');

    const rows = await db.read(BidPriorityRules)
      .where({ ruleSet_scenario: current.ruleSet_scenario })
      .orderBy('sequence asc');
    const index = rows.findIndex((row) => row.ID === ruleId);
    const neighborIndex = direction === 'UP' ? index - 1 : index + 1;
    if (index < 0 || neighborIndex < 0 || neighborIndex >= rows.length) {
      return {
        success: true,
        message: `Rule is already at the ${direction === 'UP' ? 'top' : 'bottom'} of the scenario.`,
        sequence: Number(current.sequence || 0)
      };
    }

    const neighbor = rows[neighborIndex];
    const currentSequence = Number(current.sequence);
    const neighborSequence = Number(neighbor.sequence);
    // Use an unused positive sequence because the database service enforces
    // positive whole numbers even for the temporary swap value.
    const maximumSequence = rows.reduce((maximum, row) => Math.max(maximum, Number(row.sequence || 0)), 0);
    const temporarySequence = maximumSequence + 1000000;

    const lastChangedAt = new Date().toISOString();
    const lastChangedBy = stringValue(req.user && req.user.id) || 'BIDCONNECT_ADMIN';
    try {
      await db.update(BidPriorityRules).set({ sequence: temporarySequence, lastChangedAt, lastChangedBy }).where({ ID: current.ID });
      await db.update(BidPriorityRules).set({ sequence: currentSequence, lastChangedAt, lastChangedBy }).where({ ID: neighbor.ID });
      await db.update(BidPriorityRules).set({ sequence: neighborSequence, lastChangedAt, lastChangedBy }).where({ ID: current.ID });
    } catch (error) {
      try {
        await db.update(BidPriorityRules).set({ sequence: currentSequence }).where({ ID: current.ID });
        await db.update(BidPriorityRules).set({ sequence: neighborSequence }).where({ ID: neighbor.ID });
      } catch (restoreError) {
        console.error('[AdminService] Rule sequence restore failed:', restoreError);
      }
      return req.error(500, `Unable to reorder priority rule: ${error.message}`);
    }

    return {
      success: true,
      message: `Rule moved ${direction.toLowerCase()}.`,
      sequence: neighborSequence
    };
  });

  this.on('reorderPriorityRule', async (req) => {
    const ruleId = stringValue(req.data.ruleId);
    const targetRuleId = stringValue(req.data.targetRuleId);
    const dropPosition = upper(req.data.dropPosition || 'BEFORE');
    if (!ruleId || !targetRuleId) return req.error(400, 'ruleId and targetRuleId are required.');
    if (!['BEFORE', 'AFTER'].includes(dropPosition)) {
      return req.error(400, 'dropPosition must be BEFORE or AFTER.');
    }
    if (ruleId === targetRuleId) {
      return { success: true, message: 'Rule is already in that position.', sequence: 0 };
    }

    const { BidPriorityRules } = db.entities;
    const [current, target] = await Promise.all([
      one(db.read(BidPriorityRules).where({ ID: ruleId })),
      one(db.read(BidPriorityRules).where({ ID: targetRuleId }))
    ]);
    if (!current || !target) return req.error(404, 'Priority rule or drop target was not found.');
    if (current.ruleSet_scenario !== target.ruleSet_scenario) {
      return req.error(400, 'Rules can only be reordered inside the same scenario.');
    }

    const originalRows = await db.read(BidPriorityRules)
      .where({ ruleSet_scenario: current.ruleSet_scenario })
      .orderBy('sequence asc');
    const reorderedRows = originalRows.filter((row) => row.ID !== ruleId);
    const targetIndex = reorderedRows.findIndex((row) => row.ID === targetRuleId);
    if (targetIndex < 0) return req.error(404, 'Drop target is no longer available.');
    reorderedRows.splice(targetIndex + (dropPosition === 'AFTER' ? 1 : 0), 0, current);

    const originalSequences = new Map(originalRows.map((row) => [row.ID, Number(row.sequence)]));
    const maximumSequence = originalRows.reduce(
      (maximum, row) => Math.max(maximum, Number(row.sequence || 0)),
      0
    );
    const temporaryBase = maximumSequence + 1000000;
    const lastChangedAt = new Date().toISOString();
    const lastChangedBy = stringValue(req.user && req.user.id) || 'BIDCONNECT_ADMIN';
    const applySequences = async (rows, sequenceForIndex) => {
      for (let index = 0; index < rows.length; index += 1) {
        await db.update(BidPriorityRules)
          .set({ sequence: sequenceForIndex(rows[index], index), lastChangedAt, lastChangedBy })
          .where({ ID: rows[index].ID });
      }
    };

    try {
      await applySequences(reorderedRows, (_row, index) => temporaryBase + ((index + 1) * 10));
      await applySequences(reorderedRows, (_row, index) => (index + 1) * 10);
    } catch (error) {
      try {
        const restoreBase = temporaryBase + 1000000;
        await applySequences(originalRows, (_row, index) => restoreBase + ((index + 1) * 10));
        await applySequences(originalRows, (row) => originalSequences.get(row.ID));
      } catch (restoreError) {
        console.error('[AdminService] Drag reorder restore failed:', restoreError);
      }
      return req.error(500, `Unable to reorder priority rule: ${error.message}`);
    }

    const newIndex = reorderedRows.findIndex((row) => row.ID === ruleId);
    const newSequence = (newIndex + 1) * 10;
    return {
      success: true,
      message: `Rule moved ${dropPosition.toLowerCase()} the selected row.`,
      sequence: newSequence
    };
  });


  this.on('capturePriorityRuleConfiguration', async (req) => {
    try {
      const actor = stringValue(req.user && req.user.id) || 'BIDCONNECT_ADMIN';
      return await captureWorkingRuleConfiguration(db, actor);
    } catch (error) {
      console.error('[AdminService] Rule edit baseline capture failed:', error);
      return req.error(error.statusCode || 500, error.message || 'The Rule edit baseline could not be captured.');
    }
  });

  this.on('restorePriorityRuleConfiguration', async (req) => {
    try {
      const result = await restoreWorkingRuleConfiguration(db, req.data.snapshotJson);
      return {
        success: true,
        restoredRuleCount: result.restoredRuleCount,
        message: `All uncommitted Union Rule changes were discarded. ${result.restoredRuleCount} Rule row(s) were restored.`
      };
    } catch (error) {
      console.error('[AdminService] Rule edit baseline restore failed:', error);
      return req.error(error.statusCode || 500, error.message || 'The Rule edit baseline could not be restored.');
    }
  });

  this.on('commitPriorityRuleSet', async (req) => {
    const committedScenario = upper(req.data.scenario);
    if (!SUPPORTED_SCENARIOS.has(committedScenario)) {
      return req.error(400, `Scenario must be one of ${Array.from(SUPPORTED_SCENARIOS).join(', ')}.`);
    }

    try {
      const { BidPriorityRuleSets, BidPriorityRules, BidPriorityRuleArchives } = db.entities;
      await normalizeStoredRuleChoiceValues(db);
      const [ruleSetRows, ruleRows] = await Promise.all([
        db.read(BidPriorityRuleSets),
        db.read(BidPriorityRules).orderBy('ruleSet_scenario asc', 'sequence asc')
      ]);
      const ruleSetsByScenario = {};
      const rulesByScenario = {};
      for (const scenario of Array.from(SUPPORTED_SCENARIOS).sort()) {
        const ruleSet = (ruleSetRows || []).find((row) => row.scenario === scenario) || null;
        const rules = (ruleRows || [])
          .filter((row) => row.ruleSet_scenario === scenario)
          .sort((left, right) => Number(left.sequence || 0) - Number(right.sequence || 0));
        validateCommitRows(scenario, ruleSet, rules);
        if (ruleSet) ruleSetsByScenario[scenario] = archiveRuleSet(ruleSet);
        rulesByScenario[scenario] = rules.map(storedRule);
      }

      const committedAt = new Date().toISOString();
      const committedBy = stringValue(req.user && req.user.id) || 'anonymous';
      const versionSummary = Array.from(SUPPORTED_SCENARIOS).sort()
        .map((scenario) => `${scenario}:${ruleSetsByScenario[scenario] && ruleSetsByScenario[scenario].version || ''}`)
        .join('|');
      const ruleCount = Object.values(rulesByScenario).reduce((count, rows) => count + rows.length, 0);
      const archiveLabel = `Union Rule Set - ${committedAt.replace('T', ' ').replace('Z', ' UTC')} (${committedScenario})`;
      const snapshot = {
        archiveFormat: RULE_ARCHIVE_FORMAT,
        committedAt,
        committedBy,
        committedScenario,
        versionSummary,
        ruleSetsByScenario,
        rulesByScenario
      };
      const snapshotJson = JSON.stringify(snapshot);
      const archiveKey = cds.utils.uuid();
      await db.create(BidPriorityRuleArchives).entries({
        ID: archiveKey,
        archiveLabel,
        committedScenario,
        committedAt,
        committedBy,
        versionSummary,
        ruleCount,
        snapshotSha256: sha256(snapshotJson),
        snapshotJson
      });

      return {
        success: true,
        archiveKey,
        archiveLabel,
        committedAt,
        committedBy,
        committedScenario,
        ruleCount,
        message: `The complete Union Rule Set was committed and archived with ${ruleCount} total rule row(s).`
      };
    } catch (error) {
      console.error('[AdminService] Rule-set commit failed:', error);
      return req.error(error.statusCode || 500, error.message || 'Union Rule Set could not be committed.');
    }
  });



  this.on('exportPriorityRules', async (req) => {
    const scenario = upper(req.data.scenario);
    if (!SUPPORTED_SCENARIOS.has(scenario)) {
      return req.error(400, `Scenario must be one of ${Array.from(SUPPORTED_SCENARIOS).join(', ')}.`);
    }
    const rows = await db.read(db.entities.BidPriorityRules)
      .where({ ruleSet_scenario: scenario })
      .orderBy('sequence asc');
    const csvContent = '\uFEFF' + [
      RULE_CSV_COLUMN_NAMES.map(csvEscape).join(','),
      ...rows.map((row) => ruleToCsv(row).map(csvEscape).join(','))
    ].join('\r\n');
    return {
      fileName: `BidConnect_${scenario}_Priority_Rules.csv`,
      csvContent,
      rowCount: rows.length
    };
  });

  this.on('importPriorityRules', async (req) => {
    const scenario = upper(req.data.scenario);
    const mode = upper(req.data.mode || 'REPLACE');
    if (!SUPPORTED_SCENARIOS.has(scenario)) {
      return req.error(400, `Scenario must be one of ${Array.from(SUPPORTED_SCENARIOS).join(', ')}.`);
    }
    if (!['REPLACE', 'MERGE'].includes(mode)) {
      return req.error(400, 'Import mode must be REPLACE or MERGE.');
    }

    let importedRows;
    try {
      importedRows = parseRuleCsv(req.data.csvContent, scenario);
    } catch (error) {
      return req.error(400, error.message);
    }

    const { BidPriorityRules } = db.entities;
    const originalRows = (await db.read(BidPriorityRules)
      .where({ ruleSet_scenario: scenario })
      .orderBy('sequence asc'))
      .map(storedRule);
    const originalById = new Map(originalRows.map((row) => [row.ID, row]));
    const importedById = new Map(importedRows.map((row) => [row.ID, row]));
    const finalById = mode === 'MERGE'
      ? new Map(originalRows.map((row) => [row.ID, row]))
      : new Map();
    importedRows.forEach((row) => finalById.set(row.ID, row));
    const finalRows = Array.from(finalById.values()).sort((left, right) => left.sequence - right.sequence);
    const finalSequences = new Set();
    for (const row of finalRows) {
      if (finalSequences.has(row.sequence)) {
        return req.error(400, `Final ${scenario} configuration contains duplicate sequence ${row.sequence}.`);
      }
      finalSequences.add(row.sequence);
    }

    const maximumSequence = Math.max(0, ...originalRows.map((row) => Number(row.sequence || 0)), ...finalRows.map((row) => Number(row.sequence || 0)));
    const temporaryBase = maximumSequence + 1000000;
    const createdIds = [];
    const lastChangedAt = new Date().toISOString();
    const lastChangedBy = stringValue(req.user && req.user.id) || 'BIDCONNECT_ADMIN';
    const applyRule = async (row, exists, preserveAudit = false) => {
      const payload = {
        ...writableRulePayload(row),
        lastChangedAt: preserveAudit ? (row.lastChangedAt || row.modifiedAt || null) : lastChangedAt,
        lastChangedBy: preserveAudit ? (row.lastChangedBy || row.modifiedBy || '') : lastChangedBy
      };
      if (exists) {
        await db.update(BidPriorityRules).set(payload).where({ ID: row.ID });
      } else {
        await db.create(BidPriorityRules).entries({
          ID: row.ID,
          ruleSet_scenario: scenario,
          ...payload
        });
        createdIds.push(row.ID);
      }
    };

    try {
      for (let index = 0; index < originalRows.length; index += 1) {
        await db.update(BidPriorityRules)
          .set({ sequence: temporaryBase + ((index + 1) * 10) })
          .where({ ID: originalRows[index].ID });
      }
      for (const row of finalRows) {
        await applyRule(row, originalById.has(row.ID));
      }
      if (mode === 'REPLACE') {
        for (const row of originalRows) {
          if (!finalById.has(row.ID)) await db.delete(BidPriorityRules).where({ ID: row.ID });
        }
      }
    } catch (error) {
      try {
        const currentRows = await db.read(BidPriorityRules).where({ ruleSet_scenario: scenario });
        const rollbackBase = temporaryBase + 1000000;
        for (let index = 0; index < currentRows.length; index += 1) {
          await db.update(BidPriorityRules)
            .set({ sequence: rollbackBase + ((index + 1) * 10) })
            .where({ ID: currentRows[index].ID });
        }
        for (const current of currentRows) {
          if (!originalById.has(current.ID)) await db.delete(BidPriorityRules).where({ ID: current.ID });
        }
        const currentIds = new Set(currentRows.map((row) => row.ID));
        for (const original of originalRows) {
          await applyRule(original, currentIds.has(original.ID), true);
        }
      } catch (restoreError) {
        console.error('[AdminService] Priority-rule import rollback failed:', restoreError);
      }
      return req.error(500, `Priority-rule import failed: ${error.message}`);
    }

    const createdCount = importedRows.filter((row) => !originalById.has(row.ID)).length;
    const updatedCount = importedRows.filter((row) => originalById.has(row.ID)).length;
    const deletedCount = mode === 'REPLACE'
      ? originalRows.filter((row) => !importedById.has(row.ID)).length
      : 0;
    return {
      success: true,
      scenario,
      mode,
      rowCount: finalRows.length,
      createdCount,
      updatedCount,
      deletedCount,
      message: `${scenario} priority rules imported successfully in ${mode.toLowerCase()} mode.`
    };
  });

  this.on('exportAdminTable', async (req) => {
    const tableKey = upper(req.data.tableKey);
    const exportAll = req.data.exportAll === true;
    const definition = ADMIN_TABLES[tableKey];
    if (!definition) return req.error(400, 'Unsupported administration table.');

    const entity = db.entities[definition.entity];
    const totalRowCount = await countAdminRows(db, entity, definition);
    const maximumRows = exportAll ? Number.MAX_SAFE_INTEGER : ADMIN_EXPORT_DEFAULT_LIMIT;

    if (tableKey === 'EMAIL_ACTION_MAPPING') {
      const [rows, actions] = await Promise.all([
        readAdminRowsPaged(db, entity, maximumRows),
        readAdminRowsPaged(db, db.entities.ApplicantActions, Number.MAX_SAFE_INTEGER)
      ]);
      const actionNames = new Map((actions || []).map((action) => [Number(action.ActionType), String(action.ActionDesc || '')]));
      const sortedRows = (rows || []).slice().sort((left, right) => {
        const leftName = actionNames.get(Number(left.ActionType)) || `Action ${left.ActionType}`;
        const rightName = actionNames.get(Number(right.ActionType)) || `Action ${right.ActionType}`;
        return leftName.localeCompare(rightName) || String(left.ActionRsn || '').localeCompare(String(right.ActionRsn || ''));
      });
      const lines = sortedRows.map((row) => [
        row.ID,
        row.ActionType,
        actionNames.get(Number(row.ActionType)) || `Action ${row.ActionType}`,
        row.ActionRsn || '',
        row.ActionRsnDesc || '',
        row.EmailEnabled === true ? 'TRUE' : 'FALSE',
        row.EmailEnabled === true ? (row.EmailType || '') : '',
        row.EmailEnabled === true ? (row.EmailMode || 'REVIEW') : 'REVIEW'
      ].map(csvEscape).join(','));
      return {
        tableKey,
        fileName: definition.fileName,
        csvContent: [EMAIL_ACTION_MAPPING_CSV_HEADERS.map(csvEscape).join(','), ...lines].join('\r\n') + '\r\n',
        rowCount: sortedRows.length,
        totalRowCount,
        truncated: !exportAll && totalRowCount > ADMIN_EXPORT_DEFAULT_LIMIT
      };
    }

    const rows = await readAdminRowsPaged(db, entity, maximumRows);
    const header = adminCsvColumns(definition).map(csvEscape).join(',');
    const lines = rows.map((row) => adminRowToCsv(definition, row).map(csvEscape).join(','));
    return {
      tableKey,
      fileName: definition.fileName,
      csvContent: [header, ...lines].join('\r\n') + '\r\n',
      rowCount: rows.length,
      totalRowCount,
      truncated: !exportAll && totalRowCount > ADMIN_EXPORT_DEFAULT_LIMIT
    };
  });

  this.on('importAdminTable', async (req) => {
    const tableKey = upper(req.data.tableKey);
    const mode = upper(req.data.mode || 'MERGE');
    const definition = ADMIN_TABLES[tableKey];
    if (!definition) return req.error(400, 'Unsupported administration table.');
    if (!['MERGE', 'REPLACE'].includes(mode)) return req.error(400, 'Import mode must be MERGE or REPLACE.');
    if (definition.replaceAllowed === false && mode === 'REPLACE') {
      return req.error(400, 'Replace mode is disabled for relational test-data tables. Use Merge Rows to preserve referential integrity.');
    }

    if (tableKey === 'EMAIL_ACTION_MAPPING') {
      if (mode !== 'MERGE') return req.error(400, 'Action/Reason Email Mapping supports Merge Rows only. Source Action/Reason rows are never created or deleted by email mapping import.');
      let mappingRows;
      try {
        mappingRows = parseEmailActionMappingCsv(req.data.csvContent);
      } catch (error) {
        return req.error(400, error.message);
      }
      const [existingReasons, allTemplates] = await Promise.all([
        readAdminRowsPaged(db, db.entities.ApplicantActionReasons, Number.MAX_SAFE_INTEGER),
        readAdminRowsPaged(db, db.entities.EmailMainConfigurations, Number.MAX_SAFE_INTEGER)
      ]);
      const enabledTemplates = (allTemplates || []).filter((row) => row.enabled === true);
      const reasonById = new Map((existingReasons || []).map((row) => [Number(row.ID), row]));
      const enabledTypes = new Set((enabledTemplates || []).map((row) => String(row.emailType || '').trim()).filter(Boolean));
      const operator = req.user && req.user.id ? req.user.id : 'BIDCONNECT';
      const timestamp = new Date().toISOString();
      let updatedCount = 0;
      try {
        for (const row of mappingRows) {
          const existing = reasonById.get(row.mappingId);
          if (!existing) throw new Error(`MappingID ${row.mappingId} does not exist in Applicant Action Reasons.`);
          if (Number(existing.ActionType) !== row.actionType || String(existing.ActionRsn || '') !== row.reasonCode) {
            throw new Error(`MappingID ${row.mappingId} does not match ActionType ${row.actionType} / ReasonCode ${row.reasonCode}. Download a fresh CSV and retry.`);
          }
          if (row.emailType && !enabledTypes.has(row.emailType)) {
            throw new Error(`Email Type ${row.emailType} is not an enabled Email Template Config value.`);
          }
          await db.update(db.entities.ApplicantActionReasons).set({
            EmailEnabled: row.emailActive,
            EmailType: row.emailActive ? row.emailType : null,
            EmailMode: row.emailActive ? row.communicationMode : 'REVIEW',
            LstUpdOprID: operator,
            LstUpdDt: timestamp
          }).where({ ID: row.mappingId });
          updatedCount += 1;
        }
      } catch (error) {
        return req.error(500, `Action/Reason Email Mapping import failed: ${error.message}`);
      }
      return {
        success: true,
        tableKey,
        mode: 'MERGE',
        rowCount: existingReasons.length,
        createdCount: 0,
        updatedCount,
        deletedCount: 0,
        message: 'Action/Reason Email Mapping imported successfully. Only email-control fields were updated.'
      };
    }

    let importedRows;
    try {
      importedRows = parseAdminCsv(definition, req.data.csvContent);
    } catch (error) {
      return req.error(400, error.message);
    }

    const entity = db.entities[definition.entity];
    const existingRows = await readAdminRowsPaged(db, entity, Number.MAX_SAFE_INTEGER);

    if (tableKey === 'EMAIL_MAIN_CONFIG') {
      try {
        importedRows = importedRows.map(normalizeEmailMainConfigRow);
        let prospectiveRows;
        if (mode === 'REPLACE') {
          prospectiveRows = importedRows;
        } else {
          const byId = new Map((existingRows || []).map((row) => [String(row.ID || ''), { ...row }]));
          importedRows.forEach((row) => {
            const id = String(row.ID || '');
            byId.set(id, { ...(byId.get(id) || {}), ...row });
          });
          prospectiveRows = Array.from(byId.values());
        }
        validateEmailMainConfigCollection(prospectiveRows);
        await validateEmailMainConfigVariationValues(db, prospectiveRows);
      } catch (error) {
        return req.error(error.statusCode || 400, `Email Template Config import is invalid: ${error.message}`);
      }
    }

    if (tableKey === 'SOURCE_ACTION_REASONS') {
      const existingById = new Map((existingRows || []).map((row) => [String(row.ID), row]));
      for (const row of importedRows) {
        const existing = existingById.get(String(row.ID));
        const changed = !existing || ['ActionType', 'ActionRsn', 'AwardDispStat'].some((field) =>
          String(row[field] == null ? '' : row[field]).trim() !== String(existing[field] == null ? '' : existing[field]).trim()
        );
        if (!changed) continue;
        const message = await validateActionReasonChainReference(row, existing || null);
        if (message) return req.error(400, `Source Action Reasons import is invalid: ${message}`);
      }
    }

    if (tableKey === 'SOURCE_NEXT_ACTIONS') {
      const existingById = new Map((existingRows || []).map((row) => [String(row.ID), row]));
      for (const row of importedRows) {
        const existing = existingById.get(String(row.ID));
        const changed = !existing || ['ActionType', 'ActionRsn', 'ActionType_Next', 'ActionRsn_Next'].some((field) =>
          String(row[field] == null ? '' : row[field]).trim() !== String(existing[field] == null ? '' : existing[field]).trim()
        );
        if (!changed) continue;
        const message = await validateNextActionChainReference(row, existing || null);
        if (message) return req.error(400, `Next Available Actions import is invalid: ${message}`);
      }
    }

    if (tableKey === 'SOURCE_NEXT_AWARD_DISPOSITIONS') {
      const existingById = new Map((existingRows || []).map((row) => [String(row.ID), row]));
      for (const row of importedRows) {
        const existing = existingById.get(String(row.ID));
        const changed = !existing || ['CurrentStatus', 'NextStatus', 'Selectable'].some((field) =>
          String(row[field] == null ? '' : row[field]).trim() !== String(existing[field] == null ? '' : existing[field]).trim()
        );
        if (!changed) continue;
        const message = await validateNextAwardChainReference(row, existing || null);
        if (message) return req.error(400, `Next Available Award Dispositions import is invalid: ${message}`);
      }
    }

    if (tableKey === 'SOURCE_REQUISITION_STATUS_REASONS') {
      const statuses = await readAdminRowsPaged(db, db.entities.RequisitionStatuses, Number.MAX_SAFE_INTEGER);
      const statusCodes = new Set((statuses || []).map((row) => Number(row.ReqStat)));
      const invalid = importedRows.find((row) => !statusCodes.has(Number(row.ReqStat)));
      if (invalid) {
        return req.error(400, `Requisition Status Reason ${invalid.ReqStat}/${invalid.ReqStatReas} references Requisition Status ${invalid.ReqStat}, which is not configured.`);
      }
    }

    if (tableKey === 'SOURCE_AWARD_DISPOSITIONS') {
      const [statuses, reasons] = await Promise.all([
        readAdminRowsPaged(db, db.entities.RequisitionStatuses, Number.MAX_SAFE_INTEGER),
        readAdminRowsPaged(db, db.entities.RequisitionStatusReasons, Number.MAX_SAFE_INTEGER)
      ]);
      const statusCodes = new Set((statuses || []).map((row) => Number(row.ReqStat)));
      const reasonKeys = new Set((reasons || []).map((row) => `${Number(row.ReqStat)}|${String(row.ReqStatReas || '').trim()}`));
      const invalid = importedRows.find((row) => {
        const hasStatus = row.ReqStat !== undefined && row.ReqStat !== null && String(row.ReqStat).trim() !== '';
        const hasReason = row.ReqStatReas !== undefined && row.ReqStatReas !== null && String(row.ReqStatReas).trim() !== '';
        if (hasStatus !== hasReason) return true;
        if (!hasStatus) return false;
        return !statusCodes.has(Number(row.ReqStat)) || !reasonKeys.has(`${Number(row.ReqStat)}|${String(row.ReqStatReas).trim()}`);
      });
      if (invalid) {
        return req.error(400, `Award Disposition ${invalid.AwardDispStat} must reference a valid Requisition Status and Status Reason combination.`);
      }
    }

    const existingByKey = new Map(existingRows.map((row) => [adminTableKey(definition, row), row]));
    const importedByKey = new Map(importedRows.map((row) => [adminTableKey(definition, row), row]));
    let createdCount = 0;
    let updatedCount = 0;
    let deletedCount = 0;

    try {
      for (const row of importedRows) {
        const key = adminTableKey(definition, row);
        const existing = existingByKey.get(key);
        if (existing) {
          const payload = { ...row };
          definition.keyFields.forEach((field) => delete payload[field]);
          if (Object.keys(payload).length) {
            await db.update(entity).set(payload).where(Object.fromEntries(definition.keyFields.map((field) => [field, existing[field]])));
          }
          updatedCount += 1;
        } else {
          await db.create(entity).entries(row);
          createdCount += 1;
        }
      }
      if (mode === 'REPLACE') {
        for (const existing of existingRows) {
          const key = adminTableKey(definition, existing);
          if (!importedByKey.has(key)) {
            await db.delete(entity).where(Object.fromEntries(definition.keyFields.map((field) => [field, existing[field]])));
            deletedCount += 1;
          }
        }
      }
    } catch (error) {
      return req.error(500, `Administration-table import failed: ${error.message}`);
    }

    return {
      success: true,
      tableKey,
      mode,
      rowCount: mode === 'REPLACE' ? importedRows.length : existingRows.length + createdCount,
      createdCount,
      updatedCount,
      deletedCount,
      message: `${definition.entity} imported successfully in ${mode.toLowerCase()} mode.`
    };
  });

  this.on('validatePriorityConfiguration', async (req) => {
    const scenario = upper(req.data.scenario);
    if (!SUPPORTED_SCENARIOS.has(scenario)) {
      return req.error(400, `Scenario must be one of ${Array.from(SUPPORTED_SCENARIOS).join(', ')}.`);
    }

    const errors = [];
    const warnings = [];
    const [ruleSet, rules, lopRows, headquarterRows, serviceRepresentativeRows] = await Promise.all([
      one(db.read(db.entities.BidPriorityRuleSets).where({ scenario })),
      db.read(db.entities.BidPriorityRules)
        .where({ ruleSet_scenario: scenario, isActive: true })
        .orderBy('sequence asc'),
      db.read(db.entities.JobLOPs).where({ isActive: true }),
      db.read(db.entities.HeadquarterBidRights).where({ isActive: true }),
      db.read(db.entities.ServiceRepresentativeJobCodes).where({ isActive: true })
    ]);

    if (!ruleSet) {
      errors.push(`No rule set exists for ${scenario}.`);
    } else {
      if (ruleSet.isActive === false) errors.push(`Rule set ${scenario} is inactive.`);
      if (ruleSet.effectiveFrom && ruleSet.effectiveTo && ruleSet.effectiveFrom > ruleSet.effectiveTo) {
        errors.push(`Rule set ${scenario}: Effective From must not be after Effective To.`);
      }
      if (!stringValue(ruleSet.version)) warnings.push(`Rule set ${scenario}: version is blank.`);
    }
    if (rules.length === 0) errors.push(`No active rules exist for ${scenario}.`);

    const invalidLopPriorities = (lopRows || []).filter((row) => row.bidPriorityOverride && !isPriorityCode(row.bidPriorityOverride));
    if (invalidLopPriorities.length) errors.push(`${invalidLopPriorities.length} active LOP row(s) have invalid priority overrides.`);

    const seenSequences = new Set();
    let firstCatchAllSequence = null;
    rules.forEach((rule) => {
      const prefix = `Rule ${rule.sequence || '?'} (${rule.description || rule.ID})`;
      const sequence = Number(rule.sequence);
      if (!Number.isInteger(sequence) || sequence <= 0) errors.push(`${prefix}: sequence must be positive.`);
      if (seenSequences.has(sequence)) errors.push(`${prefix}: sequence is duplicated.`);
      seenSequences.add(sequence);
      if (rule.effectiveFrom && rule.effectiveTo && rule.effectiveFrom > rule.effectiveTo) {
        errors.push(`${prefix}: Start Date must not be after End Date.`);
      }
      if (ruleSet && ruleSet.effectiveFrom && rule.effectiveFrom && rule.effectiveFrom < ruleSet.effectiveFrom) {
        warnings.push(`${prefix}: Start Date is earlier than the Rule Set Effective From date.`);
      }
      if (ruleSet && ruleSet.effectiveTo && rule.effectiveTo && rule.effectiveTo > ruleSet.effectiveTo) {
        warnings.push(`${prefix}: End Date is later than the Rule Set Effective To date.`);
      }

      const source = upper(rule.prioritySource || 'FIXED');
      if (!ADMIN_PRIORITY_SOURCES.has(source)) errors.push(`${prefix}: unsupported priority source ${source}.`);
      if (source === 'FIXED' && !isPriorityCode(rule.priorityCode)) {
        errors.push(`${prefix}: fixed Priority Code must contain 1 to 3 A-Z/0-9 characters.`);
      }
      if (source !== 'FIXED' && rule.priorityCode) {
        warnings.push(`${prefix}: fixed Priority Code is ignored because source is ${source}.`);
      }
      if (source === 'LOP_OVERRIDE') {
        if (!(headquarterRows || []).some((row) => isPriorityCode(row.bidRightsCode))) {
          errors.push(`${prefix}: no active Headquarters Bid Rights row can supply a 1-to-3-character Bid Rights Code.`);
        }
        if (!(lopRows || []).length) {
          warnings.push(`${prefix}: LOP Override is configured but no active LOP relationship rows exist.`);
        }
        const ignoredChecks = configuredChecks(rule).filter((definition) =>
          !['lopRelationshipCheck', 'headquartersAreaCheck'].includes(definition.value)
        );
        if (ignoredChecks.length) {
          warnings.push(`${prefix}: ${ignoredChecks.map((definition) => definition.label).join(', ')} are ignored because LOP Override always evaluates only IN LOP and IN AREA.`);
        }
      }
      if (source === 'HQ_BID_RIGHTS') {
        if (!(headquarterRows || []).some((row) => isPriorityCode(row.bidRightsCode))) {
          errors.push(`${prefix}: no active Headquarter Bid Rights row can supply a 1-to-3-character code.`);
        }
        if (!isRuleCheckActive(rule, RULE_CHECK_DEFINITIONS.find((item) => item.value === 'headquartersAreaCheck'))) {
          warnings.push(`${prefix}: HQ_BID_RIGHTS is configured without an active Headquarter Area check.`);
        }
      }
      if (isRuleCheckActive(rule, RULE_CHECK_DEFINITIONS.find((item) => item.value === 'serviceRepresentativeJobCheck')) &&
          !(serviceRepresentativeRows || []).length) {
        warnings.push(`${prefix}: Service Representative check is used but no active Service Rep job codes exist.`);
      }
      const normalizedLopCheck = normalizeLopRelationshipCriterion(rule.lopRelationshipCheck);
      if (isRuleCheckActive(rule, RULE_CHECK_DEFINITIONS.find((item) => item.value === 'lopRelationshipCheck')) &&
          !ALLOWED_LOP_RELATIONSHIP_CHECKS.has(normalizedLopCheck)) {
        errors.push(`${prefix}: select a valid LOP Relationship value.`);
      }
      const normalizedAreaCheck = normalizeHeadquarterAreaCheck(rule.headquartersAreaCheck);
      if (isRuleCheckActive(rule, RULE_CHECK_DEFINITIONS.find((item) => item.value === 'headquartersAreaCheck')) &&
          !ALLOWED_HEADQUARTER_AREA_CHECKS.has(normalizedAreaCheck)) {
        errors.push(`${prefix}: select IN AREA or OUT OF AREA.`);
      }
      ENABLED_RULE_CHECK_DEFINITIONS.forEach((definition) => {
        const active = isRuleCheckActive(rule, definition);
        const value = stringValue(rule[definition.value]);
        const operator = definition.operator ? upper(rule[definition.operator] || 'EQUALS') : '';
        if (definition.operator && !SUPPORTED_COMPARISON_OPERATORS.has(operator)) {
          errors.push(`${prefix}: ${definition.label} has unsupported operator ${operator}.`);
        }
        if (definition.requiresValue !== false && active && !value) {
          errors.push(`${prefix}: ${definition.label} is active but its check value is blank.`);
        } else if (definition.requiresValue !== false && !active && value) {
          warnings.push(`${prefix}: ${definition.label} has a retained value that is ignored because the check is inactive.`);
        }
      });
      if (source === 'FIXED' && configuredChecks(rule).length === 0) {
        warnings.push(`${prefix}: no checks are active; this is a catch-all rule.`);
        if (firstCatchAllSequence === null) firstCatchAllSequence = sequence;
      } else if (firstCatchAllSequence !== null) {
        warnings.push(`${prefix}: this rule is unreachable because catch-all rule ${firstCatchAllSequence} appears earlier.`);
      }
      if (rule.stopOnMatch === false) {
        warnings.push(`${prefix}: stopOnMatch=false is retained for future use; the current engine always stops at the first match.`);
      }
    });

    const valid = errors.length === 0;
    return {
      valid,
      scenario,
      ruleCount: rules.length,
      errorCount: errors.length,
      warningCount: warnings.length,
      errors: errors.join('\n'),
      warnings: warnings.join('\n'),
      message: valid
        ? `${scenario} configuration is structurally valid with ${warnings.length} warning(s).`
        : `${scenario} configuration has ${errors.length} error(s) and ${warnings.length} warning(s).`
    };
  });
  this.before(['CREATE', 'UPDATE'], 'ApplicantActionReasons', async (req) => {
    const enabled = req.data.EmailEnabled;
    const emailType = String(req.data.EmailType || '').trim();
    const requestedMode = String(req.data.EmailMode || '').trim().toUpperCase();
    if (enabled === true && !emailType) return req.error(400, 'Select an Email Type before enabling the Action/Reason email mapping.');
    if (emailType) {
      const { EmailMainConfigurations } = db.entities;
      const rows = await db.read(EmailMainConfigurations).where({ emailType, enabled: true }).limit(1);
      if (!rows || !rows[0]) return req.error(400, `Email Type ${emailType} is not available as an enabled Email Template Config record.`);
    }
    if (requestedMode && !['REVIEW', 'AUTO'].includes(requestedMode)) {
      return req.error(400, 'Communication Mode must be REVIEW or AUTO.');
    }
    if (enabled === false) {
      req.data.EmailType = null;
      req.data.EmailMode = 'REVIEW';
    } else if (!requestedMode) {
      req.data.EmailMode = 'REVIEW';
    } else {
      req.data.EmailMode = requestedMode;
    }
    req.data.LstUpdOprID = req.user && req.user.id ? req.user.id : 'BIDCONNECT';
    req.data.LstUpdDt = new Date().toISOString();
  });

  this.before(['CREATE', 'UPDATE'], 'EmailTemplateVariables', async (req) => {
    const type = String(req.data.resolutionType || '').trim().toUpperCase();
    if (type && !['DATA_FIELD', 'DERIVED', 'TEXT_BLOCK', 'DEFAULT'].includes(type)) {
      return req.error(400, 'Variable Resolution Type must be DATA_FIELD, DERIVED, TEXT_BLOCK, or DEFAULT.');
    }
    if (req.data.canonicalName !== undefined) {
      req.data.canonicalName = String(req.data.canonicalName || '').trim().replace(/^<|>$/g, '').toLowerCase();
    }
  });

});
