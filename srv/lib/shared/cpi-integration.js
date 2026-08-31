'use strict';

const cds = require('@sap/cds');
const LOG = cds.log('CPI');
const { executeHttpRequest } = require('@sap-cloud-sdk/http-client');
const { getDestination: sdkGetDestination } = require('@sap-cloud-sdk/connectivity');
const { resilience, retry, timeout } = require('@sap-cloud-sdk/resilience');

const CPI_DESTINATION = process.env.DEST_CPI || 'capm-is-oauth-api';
const API_PATH_I0287 = '/HTR_I0287_RequisitionTrigger';
const API_PATH_I0274 = '/PositionUpdate';
// I0286 — Sodales Positive Discipline (PD) feed. Fetches active PD records for
// one or more employee LAN IDs from EC via Integration Suite (APIM).
const API_PATH_POSITIVE_DISCIPLINE = process.env.PD_API_PATH || '/PositivDiscipline';
// Positive Discipline: 'true' posts LAN IDs in the request body; otherwise a CSV query param is used.
const PD_USE_REQUEST_BODY = String(process.env.PD_USE_REQUEST_BODY || '').trim().toLowerCase() === 'true';

const TIMEOUT_MS = 30000;
const RETRY_OPTIONS = { maxRetries: 3, delay: 1000, backoffFactor: 2 };

/**
 * Triggers CPI requisition integration (I0287) when How Filled = 15.
 *
 * Collects requisition/position/award context and posts the payload
 * to the CPI endpoint via BTP destination (OAuth handled by destination service).
 *
 * @param {object} params
 * @param {object} params.db - Database service instance
 * @param {string} params.bidId - Bid UUID
 * @param {object} params.award - Award Offer record
 * @returns {Promise<{success: boolean, message?: string}>}
 */
async function triggerCpiRequisition(params) {
  const { db, bidId, award } = params;

  try {
    const {
      BidSubmissions, Requisitions, Positions, Employees, Locations, JobLevels
    } = db.entities;

    // ── Bid ──
    const bidRows = await db.read(BidSubmissions)
      .columns('ID', 'employee_employeeId', 'posting_ID', 'position_positionId')
      .where({ ID: bidId, isDeleted: false }).limit(1);
    const bid = bidRows && bidRows[0];
    if (!bid) {
      return { success: false, message: 'Bid not found for CPI trigger.' };
    }

    // ── Requisition ──
    const requisitionId = award && award.requisition_ID || null;
    let requisition = {};
    if (requisitionId && Requisitions) {
      const reqRows = await db.read(Requisitions)
        .columns('ID', 'requisitionId', 'postingDescription', 'desiredQualifications',
          'overDriverVehicleRatio', 'staffingConsultant_employeeId',
          'primaryPosition_positionId')
        .where({ ID: requisitionId, isDeleted: false }).limit(1);
      requisition = reqRows && reqRows[0] || {};
    }

    // ── Position ──
    const positionId = award && award.position_positionId || bid.position_positionId
      || requisition.primaryPosition_positionId || '';
    let position = {};
    if (positionId && Positions) {
      const posRows = await db.read(Positions)
        .columns('positionId', 'positionTitle', 'location_code', 'headquarter_code',
          'jobCode_code', 'jobLevel_code', 'jobFamily', 'department', 'manager_employeeId')
        .where({ positionId }).limit(1);
      position = posRows && posRows[0] || {};
    }

    // ── Location (for city/state/postalCode) ──
    let location = {};
    if (position.location_code && Locations) {
      const locRows = await db.read(Locations)
        .columns('code', 'description', 'city', 'state', 'postalCode')
        .where({ code: position.location_code }).limit(1);
      location = locRows && locRows[0] || {};
    }

    // ── Job Code (for title/description) ──
    let jobCodeTitle = '';
    if (position.jobCode_code) {
      const { JobCodes } = db.entities;
      if (JobCodes) {
        const jcRows = await db.read(JobCodes)
          .columns('code', 'description')
          .where({ code: position.jobCode_code }).limit(1);
        const jc = jcRows && jcRows[0];
        jobCodeTitle = jc ? jc.description || jc.code : position.jobCode_code;
      }
    }

    // ── Job Level (description from position) ──
    let jobLevel = '';
    if (position.jobLevel_code && JobLevels) {
      const jlRows = await db.read(JobLevels)
        .columns('code', 'description')
        .where({ code: position.jobLevel_code }).limit(1);
      const jl = jlRows && jlRows[0];
      jobLevel = jl ? jl.description || jl.code : position.jobLevel_code;
    }

    // ── Manager (username / LAN ID) ──
    let managerUsername = '';
    if (position.manager_employeeId && Employees) {
      const mgrRows = await db.read(Employees)
        .columns('employeeId', 'lanId', 'workEmail')
        .where({ employeeId: position.manager_employeeId }).limit(1);
      const mgr = mgrRows && mgrRows[0];
      managerUsername = mgr ? (mgr.lanId || mgr.workEmail || mgr.employeeId) : position.manager_employeeId;
    }

    // ── Staffing Consultant ──
    let staffConsultant = '';
    if (requisition.staffingConsultant_employeeId && Employees) {
      const scRows = await db.read(Employees)
        .columns('employeeId', 'legalFirstName', 'legalLastName', 'workEmail')
        .where({ employeeId: requisition.staffingConsultant_employeeId }).limit(1);
      const sc = scRows && scRows[0];
      staffConsultant = sc ? (sc.workEmail || [sc.legalFirstName, sc.legalLastName].filter(Boolean).join(' ').trim() || sc.employeeId) : '';
    }

    // ── Build CPI payload ──
    const payload = {
      staffConsultant: staffConsultant || 'N/A',
      positionId: positionId || 'N/A',
      positionTitle: position.positionTitle || 'N/A',
      reqId: requisition.requisitionId || 'N/A',
      overdriveVehicleRatio: requisition.overDriverVehicleRatio || 'N/A',
      locationCode: position.location_code || 'N/A',
      state: location.state || 'N/A',
      city: location.city || 'N/A',
      postalCode: location.postalCode || 'N/A',
      jobCodeTitle: jobCodeTitle || 'N/A',
      jobLevel: jobLevel || 'N/A',
      managerUsername: managerUsername || 'N/A',
      relocationEligible: 'N',
      jobCategory: position.jobFamily || position.jobCode_code || 'N/A',
      internalJobDescriptionHeader: requisition.postingDescription || position.positionTitle || 'N/A',
      internalJobDescription: requisition.desiredQualifications || 'N/A',
      externalJobDescriptionHeader: requisition.postingDescription || position.positionTitle || 'N/A',
      externalJobDescription: requisition.desiredQualifications || 'N/A'
    };

    // ── Call CPI via destination ──
    const response = await executeHttpRequest(
      { destinationName: CPI_DESTINATION },
      {
        method: 'POST',
        url: API_PATH_I0287,
        headers: { 'Content-Type': 'application/json' },
        data: payload
      },
      { middleware: [resilience(retry(RETRY_OPTIONS), timeout(TIMEOUT_MS))] }
    );

    const responseData = response.data || {};
    LOG.info('Requisition trigger (I0287) response for bid', bidId,
      '- status:', response.status, '- data:', JSON.stringify(responseData));
    return { success: true, data: responseData, message: `CPI I0287 triggered for requisition ${requisition.requisitionId || 'N/A'}.` };
  } catch (error) {
    LOG.error('Failed to trigger requisition integration:', error.message);
    if (error.response) {
      LOG.error('Response status:', error.response.status);
      LOG.error('Response data:', JSON.stringify(error.response.data || ''));
    }
    const statusCode = error.response && error.response.status || 500;
    const errorData = error.response && error.response.data || null;
    return { success: false, statusCode, data: errorData, message: error.message };
  }
}

/**
 * Triggers CPI position update integration (I0274) when an Award reaches AwardFilled.
 *
 * Collects employee/position/requisition/award context and posts the payload
 * to the CPI PositionUpdate endpoint via BTP destination.
 *
 * @param {object} params
 * @param {object} params.db - Database service instance
 * @param {string} params.bidId - Bid UUID
 * @param {object} params.award - Award Offer record
 * @returns {Promise<{success: boolean, message?: string}>}
 */
async function triggerCpiPositionUpdate(params) {
  const { db, bidId, award } = params;

  if (!award || String(award.status || '').trim() !== 'AwardFilled') {
    return {
      success: false,
      statusCode: 409,
      message: 'CPI I0274 position update can only be triggered when the Award status is AwardFilled.'
    };
  }

  try {
    const {
      BidSubmissions, Requisitions, Positions, Employees
    } = db.entities;

    // ── Bid ──
    const bidRows = await db.read(BidSubmissions)
      .columns('ID', 'employee_employeeId', 'posting_ID', 'position_positionId')
      .where({ ID: bidId, isDeleted: false }).limit(1);
    const bid = bidRows && bidRows[0];
    if (!bid) {
      return { success: false, message: 'Bid not found for CPI I0274 trigger.' };
    }

    // ── Employee (from BidSubmission) ──
    const employeeId = bid.employee_employeeId || '';
    let employee = {};
    if (employeeId && Employees) {
      const empRows = await db.read(Employees)
        .columns('employeeId', 'escGoldCircle')
        .where({ employeeId }).limit(1);
      employee = empRows && empRows[0] || {};
    }

    // ── Requisition ──
    const requisitionId = award && award.requisition_ID || null;
    let requisition = {};
    if (requisitionId && Requisitions) {
      const reqRows = await db.read(Requisitions)
        .columns('ID', 'requisitionId', 'primaryPosition_positionId', 'workSchedule')
        .where({ ID: requisitionId, isDeleted: false }).limit(1);
      requisition = reqRows && reqRows[0] || {};
    }

    // ── Position (from requisition's primary position) ──
    const positionId = award && award.position_positionId
      || requisition.primaryPosition_positionId
      || bid.position_positionId || '';
    let position = {};
    if (positionId && Positions) {
      const posRows = await db.read(Positions)
        .columns('positionId', 'headquarter_code', 'workSchedule')
        .where({ positionId }).limit(1);
      position = posRows && posRows[0] || {};
    }

    // ── Build CPI I0274 payload ──
    const payload = {
      Employee_ID: employeeId || 'N/A',
      PositionID: positionId || 'N/A',
      Reqs_ID: requisition.requisitionId || 'N/A',
      HQ: award && award.headquarter_code || position.headquarter_code || 'N/A',
      AwardStatus: award && award.status || 'N/A',
      EffectiveStartDate: award && award.reportDate ? new Date(award.reportDate).toISOString().slice(0, 10) : 'N/A',
      BidAction: award && award.bidAction || 'N/A',
      BIdreason: award && award.bidReason || 'N/A',
      PayscaleLevel: award && award.payScaleLevel || 'N/A',
      BaseSalary: award && award.payRate != null ? Number(award.payRate).toFixed(2) : 'N/A',
      workschedule: requisition.workSchedule || 'N/A',
      GoldCircle: employee.escGoldCircle === true ? 'Y' : 'N'
    };

    // ── Call CPI via destination ──
    const response = await executeHttpRequest(
      { destinationName: CPI_DESTINATION },
      {
        method: 'POST',
        url: API_PATH_I0274,
        headers: { 'Content-Type': 'application/json' },
        data: payload
      },
      { middleware: [resilience(retry(RETRY_OPTIONS), timeout(TIMEOUT_MS))] }
    );

    const responseData = response.data || {};
    LOG.info('Position update (I0274) response for bid', bidId,
      '- status:', response.status, '- data:', JSON.stringify(responseData));
    return { success: true, data: responseData, message: `CPI I0274 triggered for position ${positionId || 'N/A'}.` };
  } catch (error) {
    LOG.error('Failed to trigger position update integration:', error.message);
    if (error.response) {
      LOG.error('Response status:', error.response.status);
      LOG.error('Response data:', JSON.stringify(error.response.data || ''));
    }
    const statusCode = error.response && error.response.status || 500;
    const errorData = error.response && error.response.data || null;
    return { success: false, statusCode, data: errorData, message: error.message };
  }
}

// ─── Positive Discipline (PD) Feed ───────────────────────────────────────────

/** Normalizes a LAN ID input (CSV string or array) into a clean, de-duplicated array. */
function normalizeLanIds(lanIds) {
  const raw = Array.isArray(lanIds)
    ? lanIds
    : String(lanIds == null ? '' : lanIds).split(',');
  const cleaned = raw
    .map((value) => String(value == null ? '' : value).trim())
    .filter(Boolean);
  return [...new Set(cleaned)];
}

/**
 * Maps a raw Positive Discipline API row (EC_API xsodata shape) to the record
 * shape persisted in EmployeeActivePD and consumed by the Bidder Details UI.
 *
 * Existing columns are populated for backward compatibility:
 *   - pdCode      <- PD_Record_Tracking (closest to a business code)
 *   - description <- "PD_Category - PD_Level"
 *   - startDate   <- PD_Issue_Date
 *   - endDate     <- PD_Expiry_Date
 *   - status      <- PD_Status
 * Additional detail fields are carried through the new columns.
 */
function mapPdRow(row) {
  if (!row) return null;

  const category = row.PD_Category || '';
  const level = row.PD_Level || '';
  const description = [category, level].filter(Boolean).join(' - ');

  return {
    lanId: row.Employee_LAN_ID || '',
    pdCode: row.PD_Record_Tracking || '',
    description,
    startDate: row.PD_Issue_Date || '',
    endDate: row.PD_Expiry_Date || '',
    status: row.PD_Status || 'Active',
    // Extended detail
    recordTracking: row.PD_Record_Tracking || '',
    category,
    level,
    subcategory: row.PD_Subcategory || '',
    functionalArea: row.Functional_Area || '',
    createdByLanId: row.Created_by_LAN_ID || ''
  };
}

/**
 * I0286 — Sodales Positive Discipline feed.
 * Fetches Positive Discipline records for one or more employee LAN IDs via CPI.
 *
 * The endpoint supports multiple LAN IDs in a single call:
 *   - Query parameter: /PositivDiscipline?Employee_LAN_ID=AMFG,AWD7&PD_Posting_Date=2025-08-01
 *   - Request body:     { "Employee_LAN_IDs": ["AMFG","AWD7"], "PD_Posting_Date": "2025-08-01" }
 * Set PD_USE_REQUEST_BODY=true to use the request-body form.
 *
 * @param {string|string[]} lanIds   One LAN ID, a CSV string, or an array of LAN IDs.
 * @param {string} [postingDate]     Optional PD_Posting_Date filter (yyyy-MM-dd).
 * @returns {Promise<Array<{lanId,pdCode,description,startDate,endDate,status}>>}
 */
async function fetchPositiveDiscipline(lanIds, postingDate) {
  const ids = normalizeLanIds(lanIds);
  if (ids.length === 0) return [];

  try {
    LOG.info('Fetching Positive Discipline for', ids.length, 'employee(s).');

    let requestConfig;
    if (PD_USE_REQUEST_BODY) {
      // Only Active Positive Discipline records are relevant to bidding.
      const body = { Employee_LAN_IDs: ids, PD_Status: 'Active' };
      if (postingDate) body.PD_Posting_Date = postingDate;
      requestConfig = {
        method: 'POST',
        url: API_PATH_POSITIVE_DISCIPLINE,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        data: body,
        timeout: TIMEOUT_MS,
        fetchCsrfToken: false
      };
    } else {
      // Only Active Positive Discipline records are relevant to bidding.
      const params = { Employee_LAN_ID: ids.join(','), PD_Status: 'Active', '$format': 'json' };
      if (postingDate) params.PD_Posting_Date = postingDate;
      requestConfig = {
        method: 'GET',
        url: API_PATH_POSITIVE_DISCIPLINE,
        headers: { Accept: 'application/json' },
        params,
        timeout: TIMEOUT_MS,
        fetchCsrfToken: false
      };
    }

    const response = await executeHttpRequest(
      { destinationName: CPI_DESTINATION },
      requestConfig
    );
    // Handle OData v2 ({ d: { results: [...] } } or { d: [...] }),
    // OData v4 ({ value: [...] }), and plain array JSON responses.
    const data = response && response.data;
    let rows = [];
    if (Array.isArray(data)) {
      rows = data;
    } else if (data && data.d && Array.isArray(data.d.results)) {
      rows = data.d.results;
    } else if (data && Array.isArray(data.d)) {
      rows = data.d;
    } else if (data && Array.isArray(data.value)) {
      rows = data.value;
    }

    const mapped = rows.map(mapPdRow).filter(Boolean);
    LOG.info('Fetched', mapped.length, 'Positive Discipline record(s).');
    return mapped;
  } catch (error) {
    LOG.error('Failed to fetch Positive Discipline records:', error.message);
    if (error.response) {
      LOG.error('PD response status:', error.response.status, 'body:', JSON.stringify(error.response.data).slice(0, 300));
    }
    return [];
  }
}

/** Convenience wrapper: fetch PD records for a single LAN ID. */
async function fetchPositiveDisciplineForEmployee(lanId, postingDate) {
  return fetchPositiveDiscipline([lanId], postingDate);
}

/**
 * DIAGNOSTIC (test only): resolves the CPI destination via the SDK and reports
 * whether it was found and whether an auth token was obtained. Isolates
 * destination-lookup / token-retrieval issues from the actual API call.
 */
async function _testResolveCpiDestination() {
  const destinationName = CPI_DESTINATION;
  try {
    const dest = await sdkGetDestination({ destinationName });
    if (!dest) {
      return { found: false, destinationName, message: 'getDestination returned null/undefined.' };
    }
    const authTokens = Array.isArray(dest.authTokens) ? dest.authTokens : [];
    const tokenInfo = authTokens.map((t) => ({
      type: t.type || '',
      hasValue: Boolean(t.value),
      expiresIn: t.expiresIn || '',
      error: t.error || null
    }));
    return {
      found: true,
      destinationName,
      url: dest.url || '',
      authentication: dest.authentication || '',
      proxyType: dest.proxyType || '',
      tokenCount: authTokens.length,
      tokens: tokenInfo,
      tokenRetrievalError: tokenInfo.find((t) => t.error) ? tokenInfo.find((t) => t.error).error : null
    };
  } catch (error) {
    return {
      found: false,
      destinationName,
      error: error.message,
      cause: (error.cause && error.cause.message) || null,
      stack: String(error.stack || '').split('\n').slice(0, 4).join(' | ')
    };
  }
}

/**
 * Fetches Positive Discipline for a set of employees from CPI (multiple LAN IDs
 * in one call) and refreshes the local EmployeeActivePD table for those
 * employees. Intended to run when a Posting closes so bidder PD is up to date.
 *
 * @param {object} db              Connected DB service.
 * @param {string[]} employeeIds   Employee IDs of the posting's bidders.
 * @param {string} [postingDate]   Optional PD_Posting_Date filter (yyyy-MM-dd).
 * @returns {Promise<{fetched:number, employees:number}>}
 */
async function syncPositiveDisciplineForEmployees(db, employeeIds, postingDate) {
  const { Employees, EmployeeActivePD } = db.entities;
  if (!Employees || !EmployeeActivePD) {
    LOG.warn('PD sync skipped: Employees/EmployeeActivePD entities unavailable.');
    return { fetched: 0, employees: 0 };
  }

  const uniqueEmployeeIds = [...new Set((employeeIds || [])
    .map((id) => String(id == null ? '' : id).trim())
    .filter(Boolean))];
  if (uniqueEmployeeIds.length === 0) return { fetched: 0, employees: 0 };

  // Resolve LAN IDs for the bidders and keep a LAN ID -> employeeId map.
  const employeeRows = await db.read(Employees)
    .columns('employeeId', 'lanId')
    .where({ employeeId: { in: uniqueEmployeeIds }, isDeleted: false });

  const lanToEmployee = new Map();
  for (const row of employeeRows || []) {
    const lan = String(row.lanId || '').trim();
    if (lan) lanToEmployee.set(lan.toUpperCase(), row.employeeId);
  }
  const lanIds = [...lanToEmployee.keys()];
  if (lanIds.length === 0) {
    LOG.info('PD sync: no LAN IDs resolved for', uniqueEmployeeIds.length, 'employee(s).');
    return { fetched: 0, employees: uniqueEmployeeIds.length };
  }

  // One CPI call for all bidders.
  const pdRecords = await fetchPositiveDiscipline(lanIds, postingDate);

  // Refresh EmployeeActivePD for the resolved employees: remove existing rows,
  // then insert the freshly fetched ones. Employees with no PD are simply cleared.
  const now = new Date().toISOString();
  await db.delete(EmployeeActivePD).where({ employee_employeeId: { in: uniqueEmployeeIds } });

  const inserts = [];
  for (const record of pdRecords) {
    const employeeId = lanToEmployee.get(String(record.lanId || '').trim().toUpperCase());
    if (!employeeId) continue;
    inserts.push({
      ID: cds.utils.uuid(),
      employee_employeeId: employeeId,
      pdCode: record.pdCode || '',
      description: record.description || '',
      startDate: record.startDate || null,
      endDate: record.endDate || null,
      status: record.status || 'Active',
      recordTracking: record.recordTracking || '',
      category: record.category || '',
      level: record.level || '',
      subcategory: record.subcategory || '',
      functionalArea: record.functionalArea || '',
      createdByLanId: record.createdByLanId || '',
      isDeleted: false,
      createdAt: now,
      modifiedAt: now
    });
  }
  if (inserts.length) {
    await db.create(EmployeeActivePD).entries(inserts);
  }

  LOG.info('PD sync: refreshed', inserts.length, 'record(s) for', uniqueEmployeeIds.length, 'employee(s).');
  return { fetched: inserts.length, employees: uniqueEmployeeIds.length };
}

module.exports = {
  triggerCpiRequisition,
  triggerCpiPositionUpdate,
  fetchPositiveDiscipline,
  fetchPositiveDisciplineForEmployee,
  syncPositiveDisciplineForEmployees,
  normalizeLanIds,
  _testResolveCpiDestination
};
