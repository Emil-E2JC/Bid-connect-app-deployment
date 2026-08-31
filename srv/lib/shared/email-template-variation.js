'use strict';

const PAGE_SIZE = 1000;

/**
 * Governed template variation catalog.
 *
 * The persisted format is <FACTOR_KEY>=<URL encoded value>.  The factor key is
 * allowlisted here; administrators never enter an entity/field expression.
 * Runtime matching is case-insensitive and exact after trimming.
 */
const FACTOR_DEFINITIONS = [
  { key: 'EMPLOYEE_STATUS', label: 'Employee - Status', entity: 'Employees', field: 'employeeStatus', contextKey: 'employeeStatus' },
  { key: 'EMPLOYEE_UNION', label: 'Employee - Union', entity: 'Employees', field: 'union_code', contextKey: 'employeeUnion' },
  { key: 'EMPLOYEE_HEADQUARTER', label: 'Employee - Headquarters', entity: 'Employees', field: 'headquarter_code', contextKey: 'employeeHeadquarter' },
  { key: 'EMPLOYEE_JOB_CODE', label: 'Employee - Job Code', entity: 'Employees', field: 'currentJobCode_code', contextKey: 'employeeJobCode' },
  { key: 'EMPLOYEE_LABOR_DEPT', label: 'Employee - Labor Agreement Dept', entity: 'Employees', field: 'laborAgreementDept', contextKey: 'employeeLaborAgreementDept' },
  { key: 'EMPLOYEE_PERSONNEL_AREA', label: 'Employee - Personnel Area', entity: 'Employees', field: 'personnelArea', contextKey: 'employeePersonnelArea' },
  { key: 'EMPLOYEE_PERSONNEL_SUBAREA', label: 'Employee - Personnel Subarea', entity: 'Employees', field: 'personnelSubArea', contextKey: 'employeePersonnelSubArea' },
  { key: 'EMPLOYEE_EMPLOYMENT_TYPE', label: 'Employee - Employment Type', entity: 'Employees', field: 'employmentType', contextKey: 'employeeEmploymentType' },
  { key: 'EMPLOYEE_CLASS', label: 'Employee - Employee Class', entity: 'Employees', field: 'employeeClass', contextKey: 'employeeClass' },
  { key: 'EMPLOYEE_DEPARTMENT', label: 'Employee - Department', entity: 'Employees', field: 'department', contextKey: 'employeeDepartment' },
  { key: 'EMPLOYEE_BID_UNIT', label: 'Employee - Bid Unit', entity: 'Employees', field: 'bidUnit_code', contextKey: 'employeeBidUnit' },
  { key: 'EMPLOYEE_WORK_SCHEDULE', label: 'Employee - Work Schedule', entity: 'Employees', field: 'currentWorkSchedule', contextKey: 'employeeWorkSchedule' },
  { key: 'EMPLOYEE_PAY_SCALE_AREA', label: 'Employee - Pay Scale Area', entity: 'Employees', field: 'payScaleArea', contextKey: 'employeePayScaleArea' },
  { key: 'EMPLOYEE_PAY_SCALE_TYPE', label: 'Employee - Pay Scale Type', entity: 'Employees', field: 'payScaleType', contextKey: 'employeePayScaleType' },
  { key: 'EMPLOYEE_PAY_SCALE_GROUP', label: 'Employee - Pay Scale Group', entity: 'Employees', field: 'payScaleGroup', contextKey: 'employeePayScaleGroup' },
  { key: 'EMPLOYEE_PAY_SCALE_LEVEL', label: 'Employee - Pay Scale Level', entity: 'Employees', field: 'payScaleLevel', contextKey: 'employeePayScaleLevel' },

  { key: 'BID_DISPOSITION', label: 'Bidder Detail - Disposition', entity: 'BidSubmissions', field: 'disposition', contextKey: 'bidDisposition' },
  { key: 'BID_PRIORITY', label: 'Bidder Detail - Priority', entity: 'BidSubmissions', field: 'bidPriority', contextKey: 'bidPriority' },
  { key: 'BID_PRIORITY_SCENARIO', label: 'Bidder Detail - Priority Scenario', entity: 'BidSubmissions', field: 'priorityScenario', contextKey: 'bidPriorityScenario' },
  { key: 'BID_PRIORITY_STATUS', label: 'Bidder Detail - Priority Status', entity: 'BidSubmissions', field: 'priorityStatus', contextKey: 'bidPriorityStatus' },
  { key: 'BID_A_RIGHTS', label: 'Bidder Detail - A-Rights', contextKey: 'bidARights', staticValues: ['TRUE', 'FALSE'] },

  { key: 'REQUISITION_STATUS', label: 'Requisition - Status', entity: 'Requisitions', field: 'status', contextKey: 'requisitionStatus' },
  { key: 'REQUISITION_APPROVAL_STATUS', label: 'Requisition - Approval Status', entity: 'Requisitions', field: 'approvalStatus', contextKey: 'requisitionApprovalStatus' },
  { key: 'REQUISITION_BID_CODE', label: 'Requisition - Bid Code', entity: 'Requisitions', field: 'bidCode', contextKey: 'requisitionBidCode' },
  { key: 'REQUISITION_JOB_CODE', label: 'Requisition - Job Code', entity: 'Requisitions', field: 'jobCode_code', contextKey: 'requisitionJobCode' },
  { key: 'REQUISITION_LABOR_DEPT', label: 'Requisition - Labor Agreement Dept', entity: 'Requisitions', field: 'laborAgreementDept', contextKey: 'requisitionLaborAgreementDept' },
  { key: 'REQUISITION_WORK_SCHEDULE', label: 'Requisition - Work Schedule', entity: 'Requisitions', field: 'workSchedule', contextKey: 'requisitionWorkSchedule' },
  { key: 'REQUISITION_VACANCY_REASON', label: 'Requisition - Vacancy Reason', entity: 'Requisitions', field: 'reasonForVacancy_code', contextKey: 'requisitionVacancyReason' },

  { key: 'POSITION_STATUS', label: 'Position - Status', entity: 'Positions', field: 'status', contextKey: 'positionStatus' },
  { key: 'POSITION_UNION', label: 'Position - Union', entity: 'Positions', field: 'union_code', contextKey: 'positionUnion' },
  { key: 'POSITION_HEADQUARTER', label: 'Position - Headquarters', entity: 'Positions', field: 'headquarter_code', contextKey: 'positionHeadquarter' },
  { key: 'POSITION_LOCATION', label: 'Position - Location', entity: 'Positions', field: 'location_code', contextKey: 'positionLocation' },
  { key: 'POSITION_JOB_CODE', label: 'Position - Job Code', entity: 'Positions', field: 'jobCode_code', contextKey: 'positionJobCode' },
  { key: 'POSITION_FT_PT', label: 'Position - Full-Time / Part-Time', entity: 'Positions', field: 'fullTimePartTime', contextKey: 'positionFullTimePartTime' },
  { key: 'POSITION_WORK_SCHEDULE', label: 'Position - Work Schedule', entity: 'Positions', field: 'workSchedule', contextKey: 'positionWorkSchedule' },
  { key: 'POSITION_REGULAR_TEMP', label: 'Position - Regular / Temporary', entity: 'Positions', field: 'regularTemporary', contextKey: 'positionRegularTemporary' },
  { key: 'POSITION_DEPARTMENT', label: 'Position - Department', entity: 'Positions', field: 'department', contextKey: 'positionDepartment' },
  { key: 'POSITION_PAY_SCALE_AREA', label: 'Position - Pay Scale Area', entity: 'Positions', field: 'payScaleArea', contextKey: 'positionPayScaleArea' },
  { key: 'POSITION_PAY_SCALE_TYPE', label: 'Position - Pay Scale Type', entity: 'Positions', field: 'payScaleType', contextKey: 'positionPayScaleType' },
  { key: 'POSITION_PAY_SCALE_GROUP', label: 'Position - Pay Scale Group', entity: 'Positions', field: 'payScaleGroup', contextKey: 'positionPayScaleGroup' },
  { key: 'POSITION_PAY_SCALE_LEVEL', label: 'Position - Pay Scale Level', entity: 'Positions', field: 'payScaleLevel', contextKey: 'positionPayScaleLevel' },

  { key: 'POSTING_STATUS', label: 'Posting - Status', entity: 'Postings', field: 'status', contextKey: 'postingStatus' },
  { key: 'POSTING_JOB_CODE', label: 'Posting - Job Code', entity: 'Postings', field: 'jobCode_code', contextKey: 'postingJobCode' },
  { key: 'POSTING_LABOR_DEPT', label: 'Posting - Labor Agreement Dept', entity: 'Postings', field: 'laborAgreementDept', contextKey: 'postingLaborAgreementDept' },
  { key: 'POSTING_PRIORITY_SCENARIO', label: 'Posting - Priority Scenario', entity: 'Postings', field: 'priorityScenario', contextKey: 'postingPriorityScenario' }
];

const FACTOR_BY_KEY = new Map(FACTOR_DEFINITIONS.map((definition) => [definition.key, definition]));

function normalizedComparable(value) {
  if (value === true) return 'TRUE';
  if (value === false) return 'FALSE';
  return String(value === null || value === undefined ? '' : value).trim().toUpperCase();
}

function encodeValue(value) {
  return encodeURIComponent(String(value === null || value === undefined ? '' : value).trim());
}

function decodeValue(value) {
  try {
    return decodeURIComponent(String(value || ''));
  } catch (error) {
    return String(value || '');
  }
}

function parseVariationFactor(rawValue) {
  const raw = String(rawValue || '').trim();
  if (!raw) return null;
  const separator = raw.indexOf('=');
  if (separator <= 0 || separator === raw.length - 1) return null;
  const factorKey = raw.slice(0, separator).trim().toUpperCase();
  const value = decodeValue(raw.slice(separator + 1)).trim();
  const definition = FACTOR_BY_KEY.get(factorKey);
  if (!definition || !value) return null;
  return { factorKey, value, definition };
}

function normalizeVariationFactor(rawValue) {
  const raw = String(rawValue || '').trim();
  if (!raw) return '';
  const parsed = parseVariationFactor(raw);
  if (!parsed) {
    const error = new Error(`Variation Factor '${raw}' is not supported. Select a governed value from the dropdown.`);
    error.statusCode = 400;
    throw error;
  }
  return `${parsed.factorKey}=${encodeValue(parsed.value)}`;
}

function describeVariationFactor(rawValue) {
  const parsed = parseVariationFactor(rawValue);
  if (!parsed) return String(rawValue || '').trim() || 'Default - no variation';
  return `${parsed.definition.label} = ${parsed.value}`;
}

function variationFactorIdentity(rawValue) {
  const raw = String(rawValue || '').trim();
  if (!raw) return '';
  const parsed = parseVariationFactor(raw);
  if (!parsed) return raw.toUpperCase();
  return `${parsed.factorKey}=${normalizedComparable(parsed.value)}`;
}

function matchesVariationFactor(rawValue, context) {
  const parsed = parseVariationFactor(rawValue);
  if (!parsed) return false;
  const actual = context && context[parsed.definition.contextKey];
  return normalizedComparable(actual) !== '' && normalizedComparable(actual) === normalizedComparable(parsed.value);
}

function configurationError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode || 409;
  return error;
}

function selectEmailTemplate(templateRows, context, emailType) {
  const rows = (templateRows || []).filter((row) => row && row.enabled !== false);
  const variations = [];
  const defaults = [];

  for (const row of rows) {
    const rawFactor = String(row.variationFactor || '').trim();
    if (!rawFactor) {
      defaults.push(row);
      continue;
    }
    let normalized;
    try {
      normalized = normalizeVariationFactor(rawFactor);
    } catch (error) {
      throw configurationError(`Email Type ${emailType}: ${error.message}`, 409);
    }
    if (matchesVariationFactor(normalized, context)) variations.push(row);
  }

  if (variations.length > 1) {
    const labels = variations.map((row) => describeVariationFactor(row.variationFactor)).join(', ');
    throw configurationError(`Email Type ${emailType} has multiple matching Variation Factors (${labels}). Make the configuration unambiguous.`);
  }
  if (variations.length === 1) {
    return { template: variations[0], selectionMode: 'VARIATION', matchedVariationFactor: String(variations[0].variationFactor || '') };
  }
  if (defaults.length > 1) {
    throw configurationError(`Email Type ${emailType} has more than one default template. Keep only one blank Variation Factor row.`);
  }
  if (defaults.length === 1) {
    return { template: defaults[0], selectionMode: 'DEFAULT', matchedVariationFactor: '' };
  }
  throw configurationError(`Email Type ${emailType} has no matching Variation Factor and no default template.`);
}

async function readDistinctValuesByEntity(db, definitions) {
  const entityName = definitions[0] && definitions[0].entity;
  const entity = entityName && db && db.entities && db.entities[entityName];
  const valuesByFactor = new Map(definitions.map((definition) => [definition.key, new Map()]));
  if (!entity) return valuesByFactor;

  const fields = Array.from(new Set(definitions.map((definition) => definition.field).filter(Boolean)));
  let offset = 0;
  while (true) {
    const rows = await db.read(entity).columns(...fields).limit(PAGE_SIZE, offset);
    if (!Array.isArray(rows) || rows.length === 0) break;
    rows.forEach((row) => {
      definitions.forEach((definition) => {
        const value = row && row[definition.field];
        const text = value === true ? 'TRUE' : value === false ? 'FALSE' : String(value === null || value === undefined ? '' : value).trim();
        if (!text) return;
        const values = valuesByFactor.get(definition.key);
        const compareKey = normalizedComparable(text);
        if (!values.has(compareKey)) values.set(compareKey, text);
      });
    });
    offset += rows.length;
    if (rows.length < PAGE_SIZE) break;
  }
  return valuesByFactor;
}

async function getVariationFactorOptions(db) {
  const factors = [{ key: '', text: 'Default - no variation' }].concat(
    FACTOR_DEFINITIONS.map((definition) => ({ key: definition.key, text: definition.label }))
  );
  const values = [];
  const seenValues = new Set();

  const definitionsByEntity = new Map();
  FACTOR_DEFINITIONS.filter((definition) => definition.entity).forEach((definition) => {
    const list = definitionsByEntity.get(definition.entity) || [];
    list.push(definition);
    definitionsByEntity.set(definition.entity, list);
  });

  const valuesByFactor = new Map();
  for (const definitions of definitionsByEntity.values()) {
    try {
      const entityValues = await readDistinctValuesByEntity(db, definitions);
      entityValues.forEach((factorValues, factorKey) => valuesByFactor.set(factorKey, factorValues));
    } catch (error) {
      console.warn(`[EmailVariation] Could not load ${definitions[0].entity} values: ${error.message}`);
    }
  }

  for (const definition of FACTOR_DEFINITIONS) {
    const staticValues = Array.isArray(definition.staticValues) ? definition.staticValues : null;
    const dynamicValues = valuesByFactor.get(definition.key);
    const factorValues = staticValues || (dynamicValues ? Array.from(dynamicValues.values()) : []);
    factorValues
      .slice()
      .sort((left, right) => String(left).localeCompare(String(right), undefined, { sensitivity: 'base', numeric: true }))
      .forEach((value) => {
        const canonicalKey = `${definition.key}=${encodeValue(value)}`;
        if (seenValues.has(canonicalKey)) return;
        seenValues.add(canonicalKey);
        values.push({
          key: canonicalKey,
          text: String(value),
          factorKey: definition.key,
          factorLabel: definition.label,
          value: String(value),
          configuredOnly: false
        });
      });
  }

  // Preserve configured values even when the current master/transaction data no
  // longer contains the value (for example, a historical Union or Job Code).
  const configEntity = db && db.entities && db.entities.EmailMainConfigurations;
  if (configEntity) {
    try {
      let offset = 0;
      while (true) {
        const rows = await db.read(configEntity).columns('variationFactor').limit(PAGE_SIZE, offset);
        if (!Array.isArray(rows) || rows.length === 0) break;
        rows.forEach((row) => {
          const raw = String(row && row.variationFactor || '').trim();
          if (!raw) return;
          const parsed = parseVariationFactor(raw);
          if (!parsed) return;
          const normalized = `${parsed.factorKey}=${encodeValue(parsed.value)}`;
          if (seenValues.has(normalized)) return;
          seenValues.add(normalized);
          values.push({
            key: normalized,
            text: `${parsed.value} (configured)`,
            factorKey: parsed.factorKey,
            factorLabel: parsed.definition.label,
            value: parsed.value,
            configuredOnly: true
          });
        });
        offset += rows.length;
        if (rows.length < PAGE_SIZE) break;
      }
    } catch (error) {
      console.warn(`[EmailVariation] Could not load configured Variation Factors: ${error.message}`);
    }
  }

  return { factors, values };
}

module.exports = {
  FACTOR_DEFINITIONS,
  describeVariationFactor,
  getVariationFactorOptions,
  matchesVariationFactor,
  normalizeVariationFactor,
  parseVariationFactor,
  selectEmailTemplate,
  variationFactorIdentity
};
