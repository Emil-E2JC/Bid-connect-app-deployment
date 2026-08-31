'use strict';

/**
 * Bid priority evaluation engine.
 *
 * The engine is intentionally framework-neutral. CAP services load the source
 * records and pass immutable employee snapshot data plus configuration rows to
 * this module. Each active rule is evaluated in ascending sequence, and the
 * first rule for which every configured check passes supplies the priority.
 *
 * The current Rules Studio release evaluates only the approved standard checks.
 * Persisted custom-check fields are retained for a future allowlisted catalog,
 * but they do not participate in productive priority evaluation.
 */

const {
  classifyUnionScenario,
  resolvePriorityScenarioDetails
} = require('./shared/priority-scenario');

const SUPPORTED_SCENARIOS = new Set(['IBEW', 'ESC', 'TRANSFER']);
const SUPPORTED_PRIORITY_SOURCES = new Set(['FIXED', 'LOP_OVERRIDE', 'HQ_BID_RIGHTS']);
const IMPLEMENTED_CUSTOM_CHECKS = new Set(['', 'ALWAYS', 'NEVER']);
const SUPPORTED_COMPARISON_OPERATORS = new Set(['EQUALS', 'NOT_EQUALS', 'BEGINS_WITH', 'CONTAINS']);

const stringValue = (value) => value === null || value === undefined ? '' : String(value).trim();
const upper = (value) => stringValue(value).toUpperCase();
const compact = (value) => upper(value).replace(/[\s_-]+/g, '');
const boolValue = (value) => value === true || ['TRUE', 'X', '1', 'YES', 'Y'].includes(upper(value));
const isConfigurationWildcard = (value) => upper(value) === '*';
const matchesConfiguredKey = (configuredValue, actualValue, blankIsWildcard = false) => {
  const configured = upper(configuredValue);
  return (blankIsWildcard && !configured) || isConfigurationWildcard(configured) || configured === upper(actualValue);
};
const configuredKeySpecificity = (value) => {
  const configured = upper(value);
  return configured && !isConfigurationWildcard(configured) ? 1 : 0;
};

const isPriorityCode = (value) => /^[A-Z0-9]{1,3}$/.test(upper(value));

const toIsoDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return stringValue(value).slice(0, 10);
  return date.toISOString().slice(0, 10);
};

const isEffectiveOn = (row, value) => {
  if (!row) return false;
  if (row.isActive === false || upper(row.isActive) === 'FALSE') return false;
  const date = toIsoDate(value || new Date());
  const begin = toIsoDate(row.beginDate || row.effectiveFrom);
  const end = toIsoDate(row.endDate || row.effectiveTo);
  return (!begin || begin <= date) && (!end || end >= date);
};

const splitCriteria = (criterion) => stringValue(criterion)
  .split(/[|,;]/)
  .map((token) => token.trim())
  .filter(Boolean);

const normalizeToken = (value) => compact(value);

/**
 * Flexible, explicit criterion matcher used by configuration columns.
 *
 * Supported forms:
 *   VALUE                 exact canonical match
 *   VALUE1|VALUE2         any positive value may match
 *   !VALUE or NOT:VALUE   exclusion; every exclusion must pass
 *   * / ANY               wildcard
 */
const matchesCriterion = (actualValue, configuredCriterion) => {
  const criterion = stringValue(configuredCriterion);
  if (!criterion) return true;

  const actual = normalizeToken(actualValue);
  const tokens = splitCriteria(criterion);
  const positives = [];
  const exclusions = [];

  tokens.forEach((rawToken) => {
    const token = rawToken.trim();
    const normalized = normalizeToken(token);
    if (!normalized || normalized === '*' || normalized === 'ANY') {
      positives.push('*');
      return;
    }
    if (token.startsWith('!')) {
      exclusions.push(normalizeToken(token.slice(1)));
      return;
    }
    if (/^NOT\s*:/i.test(token)) {
      exclusions.push(normalizeToken(token.replace(/^NOT\s*:/i, '')));
      return;
    }
    positives.push(normalized);
  });

  if (exclusions.some((value) => value === actual)) return false;
  if (positives.length === 0 || positives.includes('*')) return true;
  return positives.includes(actual);
};


const normalizeComparisonOperator = (value) => {
  const operator = upper(value || 'EQUALS');
  return SUPPORTED_COMPARISON_OPERATORS.has(operator) ? operator : 'EQUALS';
};

/**
 * Apply the explicit operator selected in the Admin rule grid. EQUALS retains
 * the earlier pipe-separated/wildcard syntax for backward compatibility.
 */
const matchesComparison = (actualValue, configuredCriterion, operatorValue, equalsMatcher = matchesCriterion) => {
  const operator = normalizeComparisonOperator(operatorValue);
  const criterion = stringValue(configuredCriterion);
  if (!criterion) return true;

  if (operator === 'EQUALS') return equalsMatcher(actualValue, criterion);
  if (operator === 'NOT_EQUALS') return !equalsMatcher(actualValue, criterion);

  const actual = normalizeToken(actualValue);
  const configuredTokens = splitCriteria(criterion).map(normalizeToken).filter(Boolean);
  if (!configuredTokens.length) return true;
  if (operator === 'BEGINS_WITH') return configuredTokens.some((token) => actual.startsWith(token));
  if (operator === 'CONTAINS') return configuredTokens.some((token) => actual.includes(token));
  return false;
};

const normalizeLopRelationshipCriterion = (value) => {
  const normalized = compact(value);
  if (normalized === 'NOTINLOP') return 'NOT_IN_LOP';
  if (normalized === 'INLOP') return 'IN_LOP';
  if (['LOPSAMEORHIGHER', 'SAMEORHIGHER', 'HIGHER', 'H'].includes(normalized)) return 'LOP_SAME_OR_HIGHER';
  if (['LOPNEXTLOWER', 'NEXTLOWER', 'LOWER', 'L'].includes(normalized)) return 'LOP_NEXT_LOWER';
  return upper(value);
};

const matchesLopRelationship = (actualValue, configuredCriterion) => {
  const actual = normalizeLopRelationshipCriterion(actualValue);
  const configured = normalizeLopRelationshipCriterion(configuredCriterion);
  if (configured === 'IN_LOP') return actual !== 'NOT_IN_LOP' && Boolean(actual);
  if (configured === 'NOT_IN_LOP') return actual === 'NOT_IN_LOP';
  if (configured === 'LOP_SAME_OR_HIGHER') return actual === 'LOP_SAME_OR_HIGHER';
  if (configured === 'LOP_NEXT_LOWER') return actual === 'LOP_NEXT_LOWER';
  return matchesCriterion(actual, configured);
};

const normalizeYesNo = (value) => boolValue(value) ? 'YES' : 'NO';

const normalizeFullTimePartTime = (value) => {
  const normalized = compact(value);
  if (['FULLTIME', 'FT', 'F'].includes(normalized)) return 'FULLTIME';
  if (['PARTTIME', 'PT', 'P'].includes(normalized)) return 'PARTTIME';
  return normalized;
};

const normalizeHourlySalaried = (snapshot) => {
  const candidates = [snapshot.employeeClass, snapshot.employmentType, snapshot.payScaleType]
    .map(compact)
    .filter(Boolean);
  if (candidates.some((value) => value.includes('SALAR'))) return 'SALARIED';
  if (candidates.some((value) => value.includes('HOURLY') || value === 'H')) return 'HOURLY';
  return '';
};

const calculateMonthsBetween = (startDate, endDate) => {
  const start = new Date(startDate || '');
  const end = new Date(endDate || new Date());
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return null;
  let months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth());
  if (end.getUTCDate() < start.getUTCDate()) months -= 1;
  return Math.max(months, 0);
};

/**
 * Resolve the business-data-driven scenario for a Posting. requestedScenario is
 * retained in the signature for backward compatibility but is intentionally not
 * used: the productive scenario is derived from Position Career Stage, Bid Code
 * Full/Part-Time classification, then Position Union.
 */
const resolvePostingScenarioDetails = ({ position, bidCodeFullPartTimeCd }) =>
  resolvePriorityScenarioDetails({
    careerStage: position && position.careerStage,
    bidCodeFullPartTimeCd,
    unionCode: position && (position.union_code || position.unionCode)
  });

const resolvePostingScenario = (context) => resolvePostingScenarioDetails(context || {}).scenario;

/**
 * Bid-level scenario selection is no longer driven by Employee Union. All Bids
 * on a Posting use the scenario derived for that Posting. The function remains
 * exported so older callers/tests do not break.
 */
const resolveBidScenario = ({ postingScenario }) => {
  const scenario = upper(postingScenario);
  if (!SUPPORTED_SCENARIOS.has(scenario)) {
    throw new Error('Posting priority scenario could not be resolved for this Bid.');
  }
  return scenario;
};

// Backward-compatible export name used by earlier tests and callers.
const resolveScenario = resolvePostingScenario;

const findEffectiveLopRows = ({ lopRows, postingJobCode, employeeJobCode, evaluationDate }) => {
  const targetJob = upper(postingJobCode);
  const currentJob = upper(employeeJobCode);

  return (lopRows || [])
    .filter((row) => isEffectiveOn(row, evaluationDate))
    .filter((row) =>
      matchesConfiguredKey(row.jobCode_code || row.jobCode, targetJob) &&
      matchesConfiguredKey(row.relatedJobCode_code || row.relatedJobCode, currentJob)
    )
    .sort((left, right) => {
      const beginComparison = toIsoDate(right.beginDate).localeCompare(toIsoDate(left.beginDate));
      if (beginComparison) return beginComparison;
      const updateComparison = String(right.sourceLastUpdatedAt || right.modifiedAt || '')
        .localeCompare(String(left.sourceLastUpdatedAt || left.modifiedAt || ''));
      if (updateComparison) return updateComparison;
      return String(left.ID || '').localeCompare(String(right.ID || ''));
    });
};

const selectLopRow = (parameters) => findEffectiveLopRows(parameters)[0] || null;

const lopRelationshipForRow = (row) => {
  const direction = upper(row && row.direction);
  if (direction === 'H') return 'LOP_SAME_OR_HIGHER';
  if (direction === 'L') return 'LOP_NEXT_LOWER';
  return 'IN_LOP';
};

const lopRowsForRelationship = (rows, configuredCriterion) => {
  const configured = normalizeLopRelationshipCriterion(configuredCriterion);
  const effectiveRows = rows || [];
  if (configured === 'IN_LOP') return effectiveRows.slice();
  if (configured === 'LOP_SAME_OR_HIGHER') {
    return effectiveRows.filter((row) => upper(row.direction) === 'H');
  }
  if (configured === 'LOP_NEXT_LOWER') {
    return effectiveRows.filter((row) => upper(row.direction) === 'L');
  }
  return [];
};

const describeLopRelationships = (rows) => {
  if (!(rows || []).length) return 'NOT_IN_LOP';
  return Array.from(new Set(rows.map(lopRelationshipForRow))).join(', ');
};

const selectHeadquarterBidRight = ({ headquarterRows, postingJobCode, postingLaborAgreementDept,
  positionHeadquarterCode, personnelSubArea, evaluationDate }) => {
  const jobCode = upper(postingJobCode);
  const laborAgreement = upper(postingLaborAgreementDept);
  const headquarter = upper(positionHeadquarterCode);
  const personnelArea = upper(personnelSubArea);

  return (headquarterRows || [])
    .filter((row) => isEffectiveOn(row, evaluationDate))
    .filter((row) =>
      matchesConfiguredKey(row.jobCode_code || row.jobCode, jobCode) &&
      matchesConfiguredKey(row.laborAgreementDept, laborAgreement, true) &&
      matchesConfiguredKey(row.headquarter_code, headquarter, true) &&
      matchesConfiguredKey(row.personnelSubArea, personnelArea, true)
    )
    .sort((left, right) => {
      const leftSpecificity =
        configuredKeySpecificity(left.jobCode_code || left.jobCode) +
        configuredKeySpecificity(left.laborAgreementDept) +
        configuredKeySpecificity(left.headquarter_code) +
        configuredKeySpecificity(left.personnelSubArea);
      const rightSpecificity =
        configuredKeySpecificity(right.jobCode_code || right.jobCode) +
        configuredKeySpecificity(right.laborAgreementDept) +
        configuredKeySpecificity(right.headquarter_code) +
        configuredKeySpecificity(right.personnelSubArea);
      const specificityComparison = rightSpecificity - leftSpecificity;
      if (specificityComparison) return specificityComparison;
      const beginComparison = toIsoDate(right.beginDate).localeCompare(toIsoDate(left.beginDate));
      if (beginComparison) return beginComparison;
      const updateComparison = String(right.sourceLastUpdatedAt || right.modifiedAt || '')
        .localeCompare(String(left.sourceLastUpdatedAt || left.modifiedAt || ''));
      if (updateComparison) return updateComparison;
      return String(left.ID || '').localeCompare(String(right.ID || ''));
    })[0] || null;
};

const isServiceRepresentativeJob = ({ serviceRepresentativeRows, postingJobCode, evaluationDate }) => {
  const postingJob = upper(postingJobCode);
  return (serviceRepresentativeRows || []).some((row) =>
    isEffectiveOn(row, evaluationDate) &&
    matchesConfiguredKey(row.jobCode_code || row.jobCode, postingJob)
  );
};

const buildContext = ({ snapshot, position, posting, bid, lopRows, headquarterRows,
  serviceRepresentativeRows, evaluationDate }) => {
  const effectiveDate = evaluationDate || posting.postingCloseDateTime || posting.endDate || new Date().toISOString();
  const postingJobCode = posting.jobCode_code || posting.jobCode || position.jobCode_code || '';
  const employeeJobCode = snapshot.currentJobCode || snapshot.currentJobCode_code || '';
  const employeeUnionCode = snapshot.unionCode || snapshot.union_code || '';
  const positionUnionCode = position.union_code || position.unionCode || '';
  const personnelSubArea = snapshot.personnelSubArea || snapshot.promoDemoArea || '';
  const positionHeadquarterCode = position.headquarter_code || position.headquarterCode ||
    position.location_code || position.locationCode || '';
  const employeePayScaleType = upper(snapshot.payScaleType);

  const matchedLopRows = findEffectiveLopRows({
    lopRows,
    postingJobCode,
    employeeJobCode,
    evaluationDate: effectiveDate
  });
  const lopRow = matchedLopRows[0] || null;
  const headquarterBidRight = selectHeadquarterBidRight({
    headquarterRows,
    postingJobCode,
    postingLaborAgreementDept: posting.laborAgreementDept,
    positionHeadquarterCode,
    personnelSubArea,
    evaluationDate: effectiveDate
  });
  const serviceRepresentative = isServiceRepresentativeJob({
    serviceRepresentativeRows,
    postingJobCode,
    evaluationDate: effectiveDate
  });

  const serviceDate = snapshot.adjustedServiceDate || snapshot.originalHireDate || snapshot.hireDate;
  const monthsWithCompany = calculateMonthsBetween(serviceDate, effectiveDate);
  const lopMinimumMonthsRaw = lopRow && lopRow.monthsWithCompany;
  const lopMinimumMonths = lopMinimumMonthsRaw === null || lopMinimumMonthsRaw === undefined ||
    stringValue(lopMinimumMonthsRaw) === '' ? 0 : Number(lopMinimumMonthsRaw);
  const lopDirection = lopRow ? upper(lopRow.direction) : '';
  const lopRelationship = !lopRow
    ? 'NOT_IN_LOP'
    : (lopDirection === 'H' ? 'LOP_SAME_OR_HIGHER' :
      (lopDirection === 'L' ? 'LOP_NEXT_LOWER' : 'IN_LOP'));
  const lopPayScale = lopRow ? upper(lopRow.payScale) : '';

  return {
    evaluationDate: effectiveDate,
    aRightsClaimed: normalizeYesNo(snapshot.bidARights !== undefined && snapshot.bidARights !== null ? snapshot.bidARights : bid.aRights),
    demotionClaimed: normalizeYesNo(snapshot.bidARights !== undefined && snapshot.bidARights !== null ? snapshot.bidARights : bid.aRights),
    employeeStatus: upper(snapshot.employeeStatus),
    employeeUnionCode,
    employeeFullTimePartTime: normalizeFullTimePartTime(snapshot.employmentType),
    employeeHourlySalaried: normalizeHourlySalaried(snapshot),
    employeePersonnelSubArea: upper(personnelSubArea),
    employeePayScaleType,
    positionUnionCode,
    postingJobCode: upper(postingJobCode),
    employeeJobCode: upper(employeeJobCode),
    lopRelationship,
    lopDirection,
    lopInLop: matchedLopRows.length > 0,
    lopMatchedRowCount: matchedLopRows.length,
    lopPayScale,
    lopPayScaleMatches: Boolean(employeePayScaleType) && matchedLopRows.some((row) =>
      upper(row.payScale) === employeePayScaleType
    ),
    lopPriorityOverride: lopRow ? upper(lopRow.bidPriorityOverride) : '',
    lopMinimumMonths: Number.isFinite(lopMinimumMonths) ? lopMinimumMonths : null,
    lopMinimumMonthsSatisfied: monthsWithCompany !== null && matchedLopRows.some((row) => {
      const requiredMonths = row.monthsWithCompany === null || row.monthsWithCompany === undefined ||
        stringValue(row.monthsWithCompany) === '' ? 0 : Number(row.monthsWithCompany);
      return Number.isFinite(requiredMonths) && monthsWithCompany >= requiredMonths;
    }),
    headquartersArea: headquarterBidRight ? 'IN_AREA' : 'OUT_OF_AREA',
    headquartersBidRightsCode: headquarterBidRight ? upper(headquarterBidRight.bidRightsCode) : '',
    serviceRepresentativeJob: serviceRepresentative ? 'YES' : 'NO',
    monthsWithCompany,
    lopRow,
    matchedLopRows,
    headquarterBidRight,
    serviceRepresentative
  };
};

const checkResult = (name, configured, actual, passed, implemented = true, detail = '', operator = '') => ({
  name,
  operator: operator ? normalizeComparisonOperator(operator) : '',
  configured: configured === null || configured === undefined ? '' : configured,
  actual: actual === null || actual === undefined ? '' : actual,
  passed: Boolean(passed),
  implemented,
  detail
});

const isRuleCheckActive = (rule, flagName, valueName) => {
  const flagValue = rule && rule[flagName];
  // Legacy fallback protects existing configuration during the DB-012 migration.
  if (flagValue === null || flagValue === undefined) {
    return stringValue(rule && rule[valueName]) !== '';
  }
  return boolValue(flagValue);
};

const missingActiveCheck = (name, configured, actual = '') => checkResult(
  name,
  configured,
  actual,
  false,
  true,
  'Check is active but no configured value was supplied.'
);

const evaluateCustomCheck = (customCheckCode) => {
  const code = upper(customCheckCode);
  if (!code) return checkResult('customCheckCode', '', '', true, true, 'No custom check configured.');
  if (code === 'ALWAYS') return checkResult('customCheckCode', code, 'ALWAYS', true, true);
  if (code === 'NEVER') return checkResult('customCheckCode', code, 'NEVER', false, true);
  return checkResult(
    'customCheckCode',
    code,
    'NOT_IMPLEMENTED',
    false,
    false,
    'Shell check is fail-closed until its approved business logic is implemented.'
  );
};

const resolvePriorityCode = (rule, context) => {
  const source = upper(rule.prioritySource || 'FIXED');
  if (!SUPPORTED_PRIORITY_SOURCES.has(source)) {
    return { code: '', source, valid: false, detail: `Unsupported priority source '${source}'.` };
  }
  let code = '';
  if (source === 'FIXED') code = upper(rule.priorityCode);
  if (source === 'LOP_OVERRIDE') code = upper(context.headquartersBidRightsCode);
  if (source === 'HQ_BID_RIGHTS') code = upper(context.headquartersBidRightsCode);
  return {
    code,
    source,
    valid: isPriorityCode(code),
    detail: isPriorityCode(code) ? '' : `Priority source ${source} did not resolve to a 1-to-3-character A-Z/0-9 code.`
  };
};

const evaluateRule = (rule, context) => {
  const source = upper(rule.prioritySource || 'FIXED');
  const checks = [];

  if (source === 'LOP_OVERRIDE') {
    checks.push(checkResult(
      'lopRelationshipCheck',
      'IN_LOP',
      context.lopRelationship,
      context.lopInLop,
      true,
      'LOP Override requires at least one active effective LOP row for the Posting and Employee Job Code.'
    ));
    checks.push(checkResult(
      'headquartersAreaCheck',
      'IN_AREA',
      context.headquartersArea,
      Boolean(context.headquarterBidRight),
      true,
      'LOP Override requires an active effective Headquarters Bid Rights row.'
    ));
    const priorityResolution = resolvePriorityCode(rule, context);
    checks.push(checkResult(
      'priorityCode',
      'HEADQUARTERS_BID_RIGHTS',
      priorityResolution.code,
      priorityResolution.valid,
      true,
      priorityResolution.detail || 'Priority is derived from the Bid Rights Code on the matching Headquarters Bid Rights row.'
    ));
    return {
      ruleId: rule.ID,
      sequence: Number(rule.sequence || 0),
      description: rule.description || '',
      prioritySource: priorityResolution.source,
      resolvedPriorityCode: priorityResolution.code,
      passed: checks.every((check) => check.passed),
      checks
    };
  }

  const addCriterionCheck = (name, flagName, operatorName, valueName, actual, equalsMatcher = matchesCriterion) => {
    if (!isRuleCheckActive(rule, flagName, valueName)) return;
    const configured = rule[valueName];
    const operator = normalizeComparisonOperator(rule[operatorName]);
    if (!stringValue(configured)) {
      checks.push(missingActiveCheck(name, configured, actual));
      return;
    }
    checks.push(checkResult(
      name,
      configured,
      actual,
      matchesComparison(actual, configured, operator, equalsMatcher),
      true,
      '',
      operator
    ));
  };

  if (isRuleCheckActive(rule, 'demotionClaimedCheckActive', 'demotionClaimedCheck')) {
    checks.push(checkResult(
      'aRightsClaimedCheck',
      'CLAIMED',
      context.aRightsClaimed,
      context.aRightsClaimed === 'YES',
      true,
      'The check passes only when the candidate selected the A-rights claim on this Bid.'
    ));
  }
  addCriterionCheck('employeeStatusCheck', 'employeeStatusCheckActive', 'employeeStatusCheckOperator',
    'employeeStatusCheck', context.employeeStatus);
  addCriterionCheck('employeeUnionCheck', 'employeeUnionCheckActive', 'employeeUnionCheckOperator',
    'employeeUnionCheck', context.employeeUnionCode);
  addCriterionCheck('employeeFullTimePartTimeCheck', 'employeeFullTimePartTimeCheckActive',
    'employeeFullTimePartTimeCheckOperator', 'employeeFullTimePartTimeCheck', context.employeeFullTimePartTime);
  addCriterionCheck('employeeHourlySalariedCheck', 'employeeHourlySalariedCheckActive',
    'employeeHourlySalariedCheckOperator', 'employeeHourlySalariedCheck', context.employeeHourlySalaried);
  addCriterionCheck('employeePersonnelSubAreaCheck', 'employeePersonnelSubAreaCheckActive',
    'employeePersonnelSubAreaCheckOperator', 'employeePersonnelSubAreaCheck', context.employeePersonnelSubArea);
  addCriterionCheck('positionUnionCheck', 'positionUnionCheckActive', 'positionUnionCheckOperator',
    'positionUnionCheck', context.positionUnionCode);

  let lopCandidateRows = (context.matchedLopRows || []).slice();
  if (isRuleCheckActive(rule, 'lopRelationshipCheckActive', 'lopRelationshipCheck')) {
    const configured = normalizeLopRelationshipCriterion(rule.lopRelationshipCheck);
    if (!configured) {
      checks.push(missingActiveCheck('lopRelationshipCheck', configured, describeLopRelationships(lopCandidateRows)));
      lopCandidateRows = [];
    } else {
      const relationshipRows = lopRowsForRelationship(lopCandidateRows, configured);
      const passed = configured === 'NOT_IN_LOP'
        ? lopCandidateRows.length === 0
        : relationshipRows.length > 0;
      checks.push(checkResult(
        'lopRelationshipCheck',
        configured,
        describeLopRelationships(lopCandidateRows),
        passed,
        true,
        `Matched effective LOP rows: ${context.lopMatchedRowCount}. H means LOP SAME OR HIGHER; L means LOP NEXT LOWER.`
      ));
      lopCandidateRows = passed && configured !== 'NOT_IN_LOP' ? relationshipRows : [];
    }
  }

  if (isRuleCheckActive(rule, 'lopPayScaleCheckActive', 'lopPayScaleCheck')) {
    const employeePayScale = upper(context.employeePayScaleType);
    const matchingPayScaleRows = lopCandidateRows.filter((row) =>
      Boolean(employeePayScale) && upper(row.payScale) === employeePayScale
    );
    const configuredPayScales = Array.from(new Set(lopCandidateRows.map((row) => upper(row.payScale) || '(blank)')));
    checks.push(checkResult(
      'lopPayScaleCheck',
      'MATCH_EMPLOYEE_PAY_SCALE_TYPE',
      `LOP ${configuredPayScales.join(', ') || '(no effective row)'} / Employee ${employeePayScale || '(blank)'}`,
      matchingPayScaleRows.length > 0,
      true,
      'At least one effective LOP row remaining after the relationship check must match the Employee Pay Scale Type.'
    ));
    lopCandidateRows = matchingPayScaleRows;
  }

  if (isRuleCheckActive(rule, 'headquartersAreaCheckActive', 'headquartersAreaCheck')) {
    let configured = compact(rule.headquartersAreaCheck);
    configured = configured === 'NOTINAREA' || configured === 'OUTOFAREA' ? 'OUT_OF_AREA' :
      (configured === 'INAREA' ? 'IN_AREA' : upper(rule.headquartersAreaCheck));
    if (!configured) {
      checks.push(missingActiveCheck('headquartersAreaCheck', configured, context.headquartersArea));
    } else {
      checks.push(checkResult(
        'headquartersAreaCheck',
        configured,
        context.headquartersArea,
        configured === context.headquartersArea,
        true,
        'The lookup uses Posting Job Code, Posting Labor Agreement Department, primary Headquarter and Bidder Personnel Subarea.'
      ));
    }
  }

  if (isRuleCheckActive(rule, 'serviceRepresentativeJobCheckActive', 'serviceRepresentativeJobCheck')) {
    checks.push(checkResult(
      'serviceRepresentativeJobCheck',
      'POSTING_JOB_IN_SERVICE_REP_TABLE',
      context.serviceRepresentativeJob,
      context.serviceRepresentativeJob === 'YES',
      true,
      'The Posting Job Code must exist on an active effective Service Representative Job row.'
    ));
  }

  if (isRuleCheckActive(rule, 'minimumMonthsWithCompanyCheckActive', 'minimumMonthsWithCompany')) {
    const matchingMonthRows = lopCandidateRows.filter((row) => {
      const requiredMonths = row.monthsWithCompany === null || row.monthsWithCompany === undefined ||
        stringValue(row.monthsWithCompany) === '' ? 0 : Number(row.monthsWithCompany);
      return Number.isFinite(requiredMonths) && context.monthsWithCompany !== null &&
        context.monthsWithCompany >= requiredMonths;
    });
    const requiredMonthValues = Array.from(new Set(lopCandidateRows.map((row) => {
      if (row.monthsWithCompany === null || row.monthsWithCompany === undefined ||
          stringValue(row.monthsWithCompany) === '') return 0;
      return Number(row.monthsWithCompany);
    }).filter(Number.isFinite)));
    checks.push(checkResult(
      'minimumMonthsWithCompany',
      requiredMonthValues.length ? requiredMonthValues.join(', ') : 'NO_EFFECTIVE_LOP_ROW',
      context.monthsWithCompany,
      matchingMonthRows.length > 0,
      true,
      'Employee Months with Company must be greater than or equal to the LOP minimum on the same effective row that passed the other active LOP checks.'
    ));
    lopCandidateRows = matchingMonthRows;
  }

  // Custom checks are currently retired and intentionally ignored.

  const priorityResolution = resolvePriorityCode(rule, context);
  checks.push(checkResult(
    'priorityCode',
    rule.prioritySource || 'FIXED',
    priorityResolution.code,
    priorityResolution.valid,
    true,
    priorityResolution.detail
  ));

  const passed = checks.every((check) => check.passed);
  return {
    ruleId: rule.ID,
    sequence: Number(rule.sequence || 0),
    description: rule.description || '',
    prioritySource: priorityResolution.source,
    resolvedPriorityCode: priorityResolution.code,
    passed,
    checks
  };
};

const evaluateBid = ({ rules, snapshot, position = {}, posting = {}, bid = {}, lopRows = [],
  headquarterRows = [], serviceRepresentativeRows = [], evaluationDate }) => {
  const context = buildContext({
    snapshot,
    position,
    posting,
    bid,
    lopRows,
    headquarterRows,
    serviceRepresentativeRows,
    evaluationDate
  });

  const orderedRules = (rules || [])
    .filter((rule) => rule && isEffectiveOn(rule, evaluationDate))
    .slice()
    .sort((left, right) => Number(left.sequence || 0) - Number(right.sequence || 0));

  const trace = [];
  let matchedRule = null;
  for (const rule of orderedRules) {
    const result = evaluateRule(rule, context);
    trace.push(result);
    if (result.passed) {
      matchedRule = rule;
      break;
    }
  }

  return {
    status: matchedRule ? 'Matched' : 'NoMatch',
    assignedPriority: matchedRule ? trace[trace.length - 1].resolvedPriorityCode : '',
    matchedRule,
    context: {
      evaluationDate: context.evaluationDate,
      aRightsClaimed: context.aRightsClaimed,
      demotionClaimed: context.demotionClaimed,
      employeeStatus: context.employeeStatus,
      employeeUnionCode: context.employeeUnionCode,
      employeeFullTimePartTime: context.employeeFullTimePartTime,
      employeeHourlySalaried: context.employeeHourlySalaried,
      employeePersonnelSubArea: context.employeePersonnelSubArea,
      positionUnionCode: context.positionUnionCode,
      postingJobCode: context.postingJobCode,
      employeeJobCode: context.employeeJobCode,
      lopRelationship: context.lopRelationship,
      lopDirection: context.lopDirection,
      lopMatchedRowCount: context.lopMatchedRowCount,
      lopPayScale: context.lopPayScale,
      employeePayScaleType: context.employeePayScaleType,
      lopPayScaleMatches: context.lopPayScaleMatches,
      lopPriorityOverride: context.lopPriorityOverride,
      lopMinimumMonths: context.lopMinimumMonths,
      lopMinimumMonthsSatisfied: context.lopMinimumMonthsSatisfied,
      headquartersArea: context.headquartersArea,
      headquartersBidRightsCode: context.headquartersBidRightsCode,
      serviceRepresentativeJob: context.serviceRepresentativeJob,
      monthsWithCompany: context.monthsWithCompany,
      matchedLopId: context.lopRow && context.lopRow.ID || '',
      matchedHeadquarterBidRightId: context.headquarterBidRight && context.headquarterBidRight.ID || ''
    },
    trace
  };
};

module.exports = {
  IMPLEMENTED_CUSTOM_CHECKS,
  SUPPORTED_COMPARISON_OPERATORS,
  SUPPORTED_PRIORITY_SOURCES,
  SUPPORTED_SCENARIOS,
  boolValue,
  buildContext,
  calculateMonthsBetween,
  classifyUnionScenario,
  evaluateBid,
  evaluateRule,
  findEffectiveLopRows,
  lopRowsForRelationship,
  isEffectiveOn,
  isPriorityCode,
  isRuleCheckActive,
  matchesComparison,
  matchesCriterion,
  matchesLopRelationship,
  normalizeLopRelationshipCriterion,
  normalizeComparisonOperator,
  resolveBidScenario,
  resolvePostingScenario,
  resolvePostingScenarioDetails,
  resolveScenario,
  stringValue,
  upper
};
