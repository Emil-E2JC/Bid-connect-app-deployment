'use strict';

/**
 * Posting Handlers — create, update, cancel postings and validate selection.
 * @module srv/lib/handlers/posting
 */

const { uniqueValues, trimText } = require('../shared/utils');
const { validatePostingDateRange } = require('../shared/validators');
const {
  isTransferBidCodeFullPartTime,
  isTransferCareerStage,
  readBidCodeFullPartTimeCd,
  readUnionClassificationValue,
  resolvePriorityScenarioDetails
} = require('../shared/priority-scenario');

// ─── Validation Helper ───────────────────────────────────────────────────────

/**
 * Validates that selected requisitions are eligible for posting creation.
 * Returns { valid, statusCode, message, requisitionRows }.
 */
async function validatePostingSelectionData(db, requisitionIds) {
  const normalizedIds = uniqueValues(requisitionIds || []);
  if (normalizedIds.length === 0) {
    return { valid: false, statusCode: 400, message: 'Select at least one Requisition.', requisitionRows: [] };
  }

  const { Requisitions, Positions, Postings, PostingRequisitions } = db.entities;

  const requisitionRows = await db.read(Requisitions)
    .columns('ID', 'requisitionId', 'status', 'approvalStatus', 'jobCode_code', 'bidCode', 'laborAgreementDept', 'primaryPosition_positionId')
    .where({ ID: { in: normalizedIds }, isDeleted: false });

  if (requisitionRows.length !== normalizedIds.length) {
    const foundIds = new Set(requisitionRows.map(r => r.ID));
    const missing = normalizedIds.filter(id => !foundIds.has(id));
    return { valid: false, statusCode: 404, message: `The following Requisition IDs were not found: ${missing.join(', ')}.`, requisitionRows };
  }

  const invalid = requisitionRows.filter(r => r.status !== 'Open' || r.approvalStatus !== 'Approved');
  if (invalid.length > 0) {
    return {
      valid: false, statusCode: 409,
      message: 'Create Posting is allowed only for Requisitions with Status Open and Approval Status Approved: ' +
        invalid.map(r => r.requisitionId || r.ID).join(', '),
      requisitionRows
    };
  }

  // Cross-Requisition compatibility rules apply only when one Posting is
  // intentionally being created for multiple Requisitions. A single approved
  // Requisition does not need a pre-existing Bid Code to create its Posting.
  if (normalizedIds.length > 1) {
    const bidCodes = uniqueValues(requisitionRows.map(r => trimText(r.bidCode)));
    if (bidCodes.length !== 1 || !bidCodes[0]) {
      return { valid: false, statusCode: 409, message: 'Selected Requisitions must have the same non-empty Bid Code before they can share one Posting.', requisitionRows };
    }

    // Compatibility check — same job code, HQ, union, FT/PT and work schedule.
    // The selected Requisitions must also derive the same Union Rules scenario.
    // A PT/IN Bid Code forces TRANSFER for all rows, so differing Career Stages
    // are harmless in that case; otherwise the transfer Career Stage category
    // must be consistent across the Positions.
    const sharedBidCodeFullPartTimeCd = await readBidCodeFullPartTimeCd(db, bidCodes[0]);
    const bidCodeForcesTransfer = isTransferBidCodeFullPartTime(sharedBidCodeFullPartTimeCd);
    const positionIds = uniqueValues(requisitionRows.map(r => r.primaryPosition_positionId));
    const positions = positionIds.length > 0
      ? await db.read(Positions).columns('positionId', 'headquarter_code', 'union_code', 'fullTimePartTime', 'workSchedule', 'careerStage').where({ positionId: { in: positionIds }, isDeleted: false })
      : [];
    const positionById = new Map(positions.map(p => [p.positionId, p]));
    const signatures = new Set(requisitionRows.map(r => {
      const p = positionById.get(r.primaryPosition_positionId) || {};
      const scenarioCategory = bidCodeForcesTransfer || isTransferCareerStage(p.careerStage)
        ? 'TRANSFER'
        : 'POSITION_UNION';
      return [
        r.jobCode_code || '',
        p.headquarter_code || '',
        p.union_code || '',
        p.fullTimePartTime || '',
        p.workSchedule || '',
        scenarioCategory
      ].join('|');
    }));
    if (signatures.size > 1) {
      return { valid: false, statusCode: 409, message: 'Selected Requisitions must have the same Job Code, Headquarters, Union, FT/PT, Work Schedule, and derived Union Rules scenario before they can share one Posting.', requisitionRows };
    }
  }

  // Check no active posting already exists
  const existingLinks = await db.read(PostingRequisitions)
    .columns('posting_ID', 'requisition_ID')
    .where({ requisition_ID: { in: normalizedIds }, isDeleted: false });
  const linkedPostingIds = uniqueValues(existingLinks.map(l => l.posting_ID));
  const activePostings = linkedPostingIds.length > 0
    ? await db.read(Postings).columns('ID', 'postingId').where({ ID: { in: linkedPostingIds }, status: 'Active', isDeleted: false })
    : [];
  const legacyActive = await db.read(Postings).columns('ID', 'postingId', 'requisition_ID')
    .where({ requisition_ID: { in: normalizedIds }, status: 'Active', isDeleted: false });

  const allActive = new Map();
  [...activePostings, ...legacyActive].forEach(p => { if (p && p.ID) allActive.set(p.ID, p); });
  if (allActive.size > 0) {
    const names = [...allActive.values()].map(p => p.postingId || 'Active Posting');
    return { valid: false, statusCode: 409, message: `A new Posting cannot be created because an Active Posting already exists: ${names.join('; ')}.`, requisitionRows };
  }

  return { valid: true, statusCode: 200, message: `${normalizedIds.length} Requisition${normalizedIds.length === 1 ? ' is' : 's are'} eligible for Posting creation.`, requisitionRows };
}

// ─── Action Handlers ─────────────────────────────────────────────────────────

function onValidateSelection(db) {
  return async (req) => {
    const requisitionIds = uniqueValues([
      req.data.requisitionId,
      ...String(req.data.requisitionIdsCsv || '').split(',').map(v => v.trim())
    ].filter(Boolean));
    const validation = await validatePostingSelectionData(db, requisitionIds);
    return { success: validation.valid, message: validation.message };
  };
}

function onCreate(db) {
  return async (req) => {
    const { requisitionId, requisitionIdsCsv, postingStartDate, postingEndDate, postingDescription, qualificationsSummary } = req.data;
    const requisitionIds = uniqueValues([requisitionId, ...String(requisitionIdsCsv || '').split(',').map(v => v.trim())].filter(Boolean));

    if (requisitionIds.length === 0 || !postingStartDate || !postingEndDate || !postingDescription || !qualificationsSummary) {
      return req.error(400, 'At least one Requisition and all Posting fields are mandatory.');
    }

    const dateValidation = validatePostingDateRange(postingStartDate, postingEndDate);
    if (!dateValidation.valid) {
      return req.error(400, `Posting End Date must be at least 7 calendar days after Posting Start Date (${dateValidation.minimumEndDate}).`);
    }

    const { Postings, PostingRequisitions, Positions } = db.entities;
    const validation = await validatePostingSelectionData(db, requisitionIds);
    if (!validation.valid) return req.error(validation.statusCode, validation.message);

    const requisitionRows = validation.requisitionRows;
    const primaryReq = requisitionRows.find(r => r.ID === requisitionIds[0]) || requisitionRows[0];

    // Derive the governed priority scenario from Position Career Stage, then
    // Bid Code Full/Part-Time classification, then Position Union.
    const primaryPositionRows = primaryReq.primaryPosition_positionId
      ? await db.read(Positions).columns('positionId', 'union_code', 'careerStage').where({ positionId: primaryReq.primaryPosition_positionId, isDeleted: false }).limit(1)
      : [];
    const primaryPosition = primaryPositionRows[0] || {};
    const bidCodeFullPartTimeCd = await readBidCodeFullPartTimeCd(db, primaryReq.bidCode);
    const positionUnionClassification = await readUnionClassificationValue(db, primaryPosition.union_code);
    let priorityScenario;
    try {
      priorityScenario = resolvePriorityScenarioDetails({
        careerStage: primaryPosition.careerStage,
        bidCodeFullPartTimeCd,
        unionCode: positionUnionClassification
      }).scenario;
    } catch (error) {
      return req.error(409, error.message);
    }

    // Generate posting ID
    const allPostingRows = await db.read(Postings).columns('postingId').where({ isDeleted: false });
    const nextNum = allPostingRows.reduce((max, r) => {
      const match = String(r.postingId || '').match(/^POST-(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0) + 1;
    const generatedPostingId = `POST-${String(nextNum).padStart(3, '0')}`;

    const createResult = await db.create(Postings).entries({
      postingId: generatedPostingId,
      status: 'Active',
      requisition_ID: primaryReq.ID,
      beginDate: postingStartDate,
      endDate: postingEndDate,
      postingOpenDateTime: `${postingStartDate}T08:00:00Z`,
      postingCloseDateTime: `${postingEndDate}T17:00:00Z`,
      statusDate: new Date().toISOString(),
      jobCode_code: primaryReq.jobCode_code || null,
      laborAgreementDept: primaryReq.laborAgreementDept || null,
      postingDescription: trimText(postingDescription),
      qualificationsSummary: trimText(qualificationsSummary),
      priorityScenario,
      priorityProcessedAt: null,
      isDeleted: false
    });
    const postingUuid = (Array.isArray(createResult) ? createResult[0] : createResult)?.ID;
    if (!postingUuid) return req.error(500, 'The database service did not return the new Posting ID.');

    for (let i = 0; i < requisitionIds.length; i++) {
      await db.create(PostingRequisitions).entries({
        posting_ID: postingUuid,
        requisition_ID: requisitionIds[i],
        isPrimary: i === 0,
        isDeleted: false
      });
    }

    return {
      success: true,
      message: `Posting ${generatedPostingId} has been created successfully and linked to ${requisitionIds.length} Requisition${requisitionIds.length === 1 ? '' : 's'}.`,
      postingID: postingUuid
    };
  };
}

function onUpdate(db) {
  return async (req) => {
    const { postingID, postingStartDate, postingEndDate, postingDescription, qualificationsSummary } = req.data;
    if (!postingID || !postingStartDate || !postingEndDate || !postingDescription || !qualificationsSummary) {
      return req.error(400, 'All Posting fields are mandatory.');
    }

    const dateValidation = validatePostingDateRange(postingStartDate, postingEndDate);
    if (!dateValidation.valid) {
      return req.error(400, `Posting End Date must be at least 7 calendar days after Posting Start Date (${dateValidation.minimumEndDate}).`);
    }

    const { Postings } = db.entities;
    const existingRows = await db.read(Postings).columns('ID', 'postingId', 'status').where({ ID: postingID, isDeleted: false }).limit(1);
    const existing = existingRows[0];
    if (!existing) return req.error(404, `No active Posting was found for ID ${postingID}.`);
    if (existing.status === 'Cancelled') return req.error(409, 'A Cancelled Posting cannot be updated.');

    await db.update(Postings).set({
      beginDate: postingStartDate,
      endDate: postingEndDate,
      postingOpenDateTime: `${postingStartDate}T08:00:00Z`,
      postingCloseDateTime: `${postingEndDate}T17:00:00Z`,
      statusDate: new Date().toISOString(),
      postingDescription: trimText(postingDescription),
      qualificationsSummary: trimText(qualificationsSummary)
    }).where({ ID: postingID, isDeleted: false });

    return { success: true, message: `Posting ${existing.postingId || postingID} has been updated successfully.`, postingID };
  };
}

function onCancel(db) {
  return async (req) => {
    const { postingID } = req.data;
    if (!postingID) return req.error(400, 'Posting ID is required.');

    const { Postings } = db.entities;
    const rows = await db.read(Postings).columns('ID', 'postingId', 'status').where({ ID: postingID, isDeleted: false }).limit(1);
    const posting = rows[0];
    if (!posting) return req.error(404, `No active Posting was found for ID ${postingID}.`);
    if (posting.status === 'Cancelled') {
      return { success: true, message: `Posting ${posting.postingId || postingID} is already cancelled.`, postingID };
    }

    await db.update(Postings).set({ status: 'Cancelled', statusDate: new Date().toISOString() }).where({ ID: postingID, isDeleted: false });
    return { success: true, message: `Posting ${posting.postingId || postingID} has been cancelled successfully.`, postingID };
  };
}

module.exports = {
  validatePostingSelectionData,
  onValidateSelection,
  onCreate,
  onUpdate,
  onCancel
};
