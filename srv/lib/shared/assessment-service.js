'use strict';

const cds = require('@sap/cds');
const LOG = cds.log('AssessmentService');
const { executeHttpRequest } = require('@sap-cloud-sdk/http-client');

// ─── HTR_EA_E0199: Assessment Eligibility Integration ────────────────────────

const DESTINATION_NAME = process.env.DEST_ASSESSMENT || 'capm-oauth-api';
const SERVICE_PATH = '/odata/v4/assessment-eligibility';

/**
 * Fetches required qualifications for a jobCode from HtrE0067JobQualification.
 * Returns list of qualId values.
 */
async function fetchRequiredQualifications(jobCode) {
  if (!jobCode) return [];

  const queryPath = `${SERVICE_PATH}/HtrE0067JobQualification?$filter=jobClassification eq '${jobCode}'`;

  try {
    LOG.info('[Assessment] Fetching required qualifications for jobCode:', jobCode);
    const response = await executeHttpRequest(
      { destinationName: DESTINATION_NAME },
      { method: 'GET', url: queryPath }
    );
    const rows = response.data && response.data.value ? response.data.value : [];
    const qualIds = [...new Set(rows.map(r => r.qualId).filter(Boolean))];
    LOG.info('[Assessment] Found', qualIds.length, 'required qualifications for jobCode', jobCode);
    return qualIds;
  } catch (error) {
    LOG.error('[Assessment] Failed to fetch qualifications for jobCode', jobCode, ':', error.message);
    return [];
  }
}

/**
 * Fetches test type IDs for given qualification IDs from HtrE0067TredTsttyp.
 * Returns list of { testTypeId, testName, qualificationId }.
 */
async function fetchTestTypesForQualifications(qualIds) {
  if (!qualIds || !qualIds.length) return [];

  const filter = qualIds.map(q => `qualificationId eq '${q}'`).join(' or ');
  const queryPath = `${SERVICE_PATH}/HtrE0067TredTsttyp?$filter=${encodeURIComponent(filter)}`;

  try {
    LOG.info('[Assessment] Fetching test types for', qualIds.length, 'qualifications');
    const response = await executeHttpRequest(
      { destinationName: DESTINATION_NAME },
      { method: 'GET', url: queryPath }
    );
    const rows = response.data && response.data.value ? response.data.value : [];
    LOG.info('[Assessment] Found', rows.length, 'test type mappings');
    return rows.map(r => ({
      testTypeId: r.testTypeId || '',
      testName: r.testName || '',
      qualificationId: r.qualificationId || ''
    }));
  } catch (error) {
    LOG.error('[Assessment] Failed to fetch test types:', error.message);
    return [];
  }
}

/**
 * Fetches assessment results for an employee filtered by specific test type IDs.
 * @param {string} pernr - Employee PERNR
 * @param {string[]} testTypeIds - Test type IDs to filter on
 * @returns {Promise<Array>} - Raw result rows
 */
async function fetchResultsForEmployee(pernr, testTypeIds) {
  if (!pernr || !testTypeIds || !testTypeIds.length) return [];

  const typeFilter = testTypeIds.map(t => `testTypeId eq '${t}'`).join(' or ');
  const filter = `pernr eq '${pernr}' and (${typeFilter})`;
  const queryPath = `${SERVICE_PATH}/HtrE0067TredReslts?$filter=${encodeURIComponent(filter)}&$orderby=testDate desc`;

  try {
    LOG.info('[Assessment] Fetching results for pernr:', pernr, 'types:', testTypeIds.join(','));
    const response = await executeHttpRequest(
      { destinationName: DESTINATION_NAME },
      { method: 'GET', url: queryPath }
    );
    const results = response.data && response.data.value ? response.data.value : [];
    LOG.info('[Assessment] Fetched', results.length, 'results for pernr', pernr);
    return results;
  } catch (error) {
    LOG.error('[Assessment] Failed to fetch results for pernr', pernr, ':', error.message);
    return [];
  }
}

/**
 * Main entry point: fetches assessments for an employee based on the posting's jobCode.
 * 1. jobCode → required qualifications (HtrE0067JobQualification)
 * 2. qualifications → test types (HtrE0067TredTsttyp)
 * 3. test types + pernr → results (HtrE0067TredReslts)
 *
 * Returns { requiredTypes: [{testTypeId, testName}], results: [raw rows] }
 */
async function fetchAssessments(pernr, jobCode) {
  if (!pernr || !jobCode) return { requiredTypes: [], results: [] };

  const qualIds = await fetchRequiredQualifications(jobCode);
  if (!qualIds.length) return { requiredTypes: [], results: [] };

  const testTypes = await fetchTestTypesForQualifications(qualIds);
  if (!testTypes.length) return { requiredTypes: testTypes, results: [] };

  const testTypeIds = [...new Set(testTypes.map(t => t.testTypeId).filter(Boolean))];
  const results = await fetchResultsForEmployee(pernr, testTypeIds);

  return { requiredTypes: testTypes, results };
}

// ─── Test Endpoints ──────────────────────────────────────────────────────────

async function _testfetchAssessments() {
  const queryPath = `${SERVICE_PATH}/HtrE0067TredReslts`;
  try {
    LOG.info('[Assessment][TEST] Fetching all:', DESTINATION_NAME, 'path:', queryPath);
    const response = await executeHttpRequest(
      { destinationName: DESTINATION_NAME },
      { method: 'GET', url: queryPath }
    );
    const results = response.data && response.data.value ? response.data.value : [];
    LOG.info('[Assessment][TEST] Fetched', results.length, 'records');
    return results;
  } catch (error) {
    LOG.error('[Assessment][TEST] Failed:', error.message);
    if (error.response) {
      LOG.error('[Assessment][TEST] Status:', error.response.status, 'Body:', JSON.stringify(error.response.data).slice(0, 300));
    }
    return [];
  }
}

async function _testfetchMetadata() {
  const metaPath = `${SERVICE_PATH}/$metadata`;
  try {
    LOG.info('[Assessment][TEST] Fetching metadata:', DESTINATION_NAME, metaPath);
    const response = await executeHttpRequest(
      { destinationName: DESTINATION_NAME },
      { method: 'GET', url: metaPath }
    );
    return typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
  } catch (error) {
    return `ERROR: ${error.message}`;
  }
}

module.exports = { fetchAssessments, _testfetchAssessments, _testfetchMetadata };
