'use strict';

const cds = require('@sap/cds');
const LOG = cds.log('CandidateService');
const { MAX_RESUME_BYTES, ALLOWED_RESUME_EXTENSIONS } = require('../shared/utils');
const { findEffectiveLopRows, upper } = require('../BidPriorityEngine');
const candidateEmail = require('../shared/candidate-email');

// ─── User Identity Resolution ────────────────────────────────────────────────

function firstIdentityValue(value) {
  if (Array.isArray(value)) return value.length ? firstIdentityValue(value[0]) : '';
  return value == null ? '' : String(value).trim();
}

function pushIdentityCandidate(target, value) {
  const normalized = firstIdentityValue(value);
  if (!normalized) return;
  if (!target.some((entry) => entry.toLowerCase() === normalized.toLowerCase())) {
    target.push(normalized);
  }
}

function getAuthenticatedEmail(req) {
  const user = req && req.user;
  if (!user) return '';

  const attrs = user.attr || {};
  const candidates = [attrs.email, attrs.mail, attrs.emailAddress];
  for (const candidate of candidates) {
    const value = firstIdentityValue(candidate);
    if (value) return value;
  }

  try {
    if (user.authInfo && typeof user.authInfo.getEmail === 'function') {
      return firstIdentityValue(user.authInfo.getEmail());
    }
  } catch (error) {
    LOG.debug('Unable to read authenticated email from authInfo:', error.message);
  }
  return '';
}

async function findEmployeeByIdentity(db, identities) {
  const { Employees } = db.entities;
  if (!Employees) return null;

  for (const identity of identities) {
    const raw = firstIdentityValue(identity);
    if (!raw) continue;

    const variants = [...new Set([raw, raw.toLowerCase(), raw.toUpperCase()])];
    for (const value of variants) {
      const lookups = [
        { employeeId: value, isDeleted: false },
        { lanId: value, isDeleted: false },
        { workEmail: value, isDeleted: false }
      ];
      for (const where of lookups) {
        const rows = await db.read(Employees).where(where).limit(1);
        if (rows[0]) return rows[0];
      }
    }
  }
  return null;
}

/**
 * Resolves the current candidate's Employee ID without weakening production
 * identity handling. Local BAS testing may use BIDCONNECT_TEST_PERNR/TEST_PERNR
 * (non-production environments only).
 */
async function getUserPernr(db, req) {
  const user = req && req.user;

  // Prefer the authenticated principal. This keeps mocked candidate1/candidate2
  // distinct and uses XSUAA pernr/email/LAN identity in deployed environments.
  const attrPernr = firstIdentityValue(user && user.attr && user.attr.pernr);
  if (attrPernr) return attrPernr;

  const identities = [];
  pushIdentityCandidate(identities, getAuthenticatedEmail(req));
  pushIdentityCandidate(identities, user && user.attr && user.attr.user_name);
  pushIdentityCandidate(identities, user && user.attr && user.attr.loginName);
  pushIdentityCandidate(identities, user && user.id);

  const employee = await findEmployeeByIdentity(db, identities);
  if (employee) return employee.employeeId;

  // Local/hybrid fallback for BAS testing (non-production only).
  const configuredTestPernr = firstIdentityValue(process.env.BIDCONNECT_TEST_PERNR || process.env.TEST_PERNR);
  if (configuredTestPernr && process.env.NODE_ENV !== 'production') return configuredTestPernr;

  if (process.env.NODE_ENV !== 'production') {
    const testEmail = firstIdentityValue(process.env.TEST_EMAIL);
    if (testEmail) {
      const testEmployee = await findEmployeeByIdentity(db, [testEmail]);
      if (testEmployee) return testEmployee.employeeId;
    }
  }

  const userId = firstIdentityValue(user && user.id);
  const isPrivileged = !userId || /^(privileged|dummy|anonymous)$/i.test(userId);

  // BAS/Fiori preview can call a mocked CAP service as the framework's
  // privileged/default user instead of one of the named mocked users.  In
  // development only, reuse the PERNR explicitly configured for candidate1.
  // This remains configuration-driven, is verified against Employee master,
  // and is never enabled for production authentication.
  if (process.env.NODE_ENV !== 'production' && isPrivileged) {
    const authConfig = cds.env && cds.env.requires && cds.env.requires.auth;
    const mockCandidatePernr = firstIdentityValue(
      authConfig && authConfig.users && authConfig.users.candidate1 &&
      authConfig.users.candidate1.attr && authConfig.users.candidate1.attr.pernr
    );
    if (mockCandidatePernr) {
      const mockEmployee = await findEmployeeByIdentity(db, [mockCandidatePernr]);
      if (mockEmployee) {
        LOG.debug(`Using configured candidate1 identity ${mockEmployee.employeeId} for local privileged BAS preview.`);
        return mockEmployee.employeeId;
      }
    }
  }

  const error = new Error(isPrivileged
    ? 'Candidate identity is not mapped to an Employee. Use a configured mocked candidate or BIDCONNECT_TEST_PERNR for local BAS testing.'
    : `No employee found for authenticated identity: ${userId}`);
  error.statusCode = 403;
  throw error;
}


async function resolvePrimaryRequisitionId(db, posting) {
  const { PostingRequisitions } = db.entities;
  if (posting && posting.requisition_ID) return posting.requisition_ID;
  if (!PostingRequisitions || !posting || !posting.ID) return null;
  const links = await db.read(PostingRequisitions)
    .where({ posting_ID: posting.ID, isPrimary: true, isDeleted: false })
    .limit(1);
  return links[0] && links[0].requisition_ID || null;
}

async function resolvePostingJobCode(db, posting) {
  if (posting && posting.jobCode_code) return posting.jobCode_code;
  const { Requisitions, Positions } = db.entities;
  const requisitionId = await resolvePrimaryRequisitionId(db, posting);
  if (!requisitionId || !Requisitions) return '';
  const requisitions = await db.read(Requisitions)
    .where({ ID: requisitionId, isDeleted: false })
    .limit(1);
  const requisition = requisitions[0];
  if (!requisition) return '';
  if (requisition.jobCode_code) return requisition.jobCode_code;
  if (!requisition.primaryPosition_positionId || !Positions) return '';
  const positions = await db.read(Positions)
    .where({ positionId: requisition.primaryPosition_positionId, isDeleted: false })
    .limit(1);
  return positions[0] && positions[0].jobCode_code || '';
}

async function findBidSubmissionRestriction(db, posting, employee, evaluationDate = new Date().toISOString()) {
  const { JobLOPs } = db.entities;
  if (!JobLOPs || !posting || !employee) return null;
  const postingJobCode = await resolvePostingJobCode(db, posting);
  const employeeJobCode = employee.currentJobCode_code || '';
  if (!postingJobCode || !employeeJobCode) return null;

  const rows = await db.read(JobLOPs).where({
    jobCode_code: postingJobCode,
    relatedJobCode_code: employeeJobCode,
    isActive: true
  });
  const effectiveRows = findEffectiveLopRows({
    lopRows: rows,
    postingJobCode,
    employeeJobCode,
    evaluationDate
  });
  return effectiveRows.find((row) => upper(row.bidPriorityOverride) === 'R') || null;
}

const LOP_RESTRICTION_MESSAGE =
  'You are not qualified to submit a Bid for this Posting because the active LOP relationship is marked Restricted (R).';

/**
 * Resolve the effective bid close timestamp from the business-facing Posting End Date.
 *
 * postingCloseDateTime is a derived technical timestamp (normally 17:00Z on endDate).
 * Test-data maintenance can legitimately update endDate without updating the derived
 * timestamp, leaving the two fields inconsistent.  In that case the visible endDate
 * remains authoritative and the standard close time is reconstructed from it.
 */
const effectivePostingCloseTime = (posting) => {
  if (!posting) return null;

  const endDate = String(posting.endDate || '').trim().slice(0, 10);
  const rawClose = String(posting.postingCloseDateTime || '').trim();
  const parsedClose = rawClose ? new Date(rawClose) : null;
  const hasValidClose = parsedClose && !Number.isNaN(parsedClose.getTime());

  if (endDate) {
    if (hasValidClose) {
      const closeDate = parsedClose.toISOString().slice(0, 10);
      if (closeDate === endDate) return parsedClose;
    }
    const derived = new Date(`${endDate}T17:00:00Z`);
    return Number.isNaN(derived.getTime()) ? null : derived;
  }

  return hasValidClose ? parsedClose : null;
};

// ─── Handler Factories ───────────────────────────────────────────────────────

function onCanSubmitBid(db) {
  return async (req) => {
    const { postingId } = req.data;
    if (!postingId) return { canSubmit: false, reason: 'Posting ID is required.' };

    const { Postings, BidSubmissions, Employees } = db.entities;
    const userPernr = await getUserPernr(db, req);

    // Check posting is active
    const postingRows = await db.read(Postings).where({ ID: postingId, status: 'Active', isDeleted: false }).limit(1);
    if (!postingRows[0]) return { canSubmit: false, reason: 'Posting is not active.' };

    // Check close date/time
    const posting = postingRows[0];
    const closeTime = effectivePostingCloseTime(posting);
    if (closeTime && closeTime <= new Date()) {
      return { canSubmit: false, reason: 'This Posting has reached its close date/time.' };
    }

    // Check no existing active bid (withdrawn bids do not block re-submission)
    const existingRows = await db.read(BidSubmissions)
      .where({ posting_ID: postingId, employee_employeeId: userPernr, isDeleted: false, disposition: { '!=': 'Withdrawn' } }).limit(1);
    if (existingRows[0]) return { canSubmit: false, reason: 'You already have an active bid for this posting.' };

    const employeeRows = await db.read(Employees)
      .where({ employeeId: userPernr, isDeleted: false })
      .limit(1);
    if (!employeeRows[0]) return { canSubmit: false, reason: `Employee ${userPernr} was not found.` };
    const restriction = await findBidSubmissionRestriction(db, posting, employeeRows[0]);
    if (restriction) return { canSubmit: false, reason: LOP_RESTRICTION_MESSAGE };

    return { canSubmit: true, reason: '' };
  };
}

function onSubmitBid(db) {
  return async (req) => {
    const {
      postingId, resumeFileName, resumeFileSize = 0,
      resumeMediaType = '', aRightsClaimed = false
    } = req.data;

    if (!postingId) return req.error(400, 'Posting ID is required');

    const normalizedFileName = String(resumeFileName || '').trim();
    const normalizedFileSize = Number(resumeFileSize || 0);
    const normalizedMediaType = String(resumeMediaType || '').trim();

    // Validate resume if provided
    if (normalizedFileName) {
      const ext = normalizedFileName.includes('.') ? normalizedFileName.split('.').pop().toLowerCase() : '';
      if (!ALLOWED_RESUME_EXTENSIONS.has(ext)) return req.error(400, 'Resume must be a PDF or DOCX file.');
      if (!Number.isFinite(normalizedFileSize) || normalizedFileSize <= 0) return req.error(400, 'Resume file size is required.');
      if (normalizedFileSize > MAX_RESUME_BYTES) return req.error(400, 'Resume file size must not exceed 1 MB.');
    }

    const userPernr = await getUserPernr(db, req);
    const { Postings, BidSubmissions, ResumeAttachments, Employees, Requisitions } = db.entities;

    // Validate posting
    const postingRows = await db.read(Postings).where({ ID: postingId }).limit(1);
    const posting = postingRows[0];
    if (!posting) return req.error(404, 'Posting not found');
    if (posting.status !== 'Active') return req.error(409, 'Bids can be submitted only for an Active Posting.');

    const closeTime = effectivePostingCloseTime(posting);
    if (closeTime && closeTime <= new Date()) {
      return req.error(409, 'This Posting has reached its close date/time and no longer accepts Bids.');
    }

    // Check duplicate (withdrawn bids do not block re-submission)
    const existingRows = await db.read(BidSubmissions)
      .where({ posting_ID: postingId, employee_employeeId: userPernr, isDeleted: false, disposition: { '!=': 'Withdrawn' } }).limit(1);
    if (existingRows[0]) return req.error(409, 'You have already submitted a bid for this posting');

    // Validate employee exists
    const employeeRows = await db.read(Employees).where({ employeeId: userPernr, isDeleted: false }).limit(1);
    if (!employeeRows[0]) return req.error(404, `Employee ${userPernr} was not found.`);

    const restriction = await findBidSubmissionRestriction(db, posting, employeeRows[0]);
    if (restriction) return req.error(409, LOP_RESTRICTION_MESSAGE);

    // Resolve primary position
    const primaryRequisitionId = await resolvePrimaryRequisitionId(db, posting);
    let bidPositionId = null;
    if (primaryRequisitionId) {
      const reqRows = await db.read(Requisitions).where({ ID: primaryRequisitionId, isDeleted: false }).limit(1);
      bidPositionId = reqRows[0] && reqRows[0].primaryPosition_positionId || null;
    }
    if (!bidPositionId) return req.error(409, 'The Posting does not have a primary Position and cannot accept a Bid.');

    // Create bid
    const createdBid = await db.create(BidSubmissions).entries({
      bidEventId: `BID-${Date.now().toString().slice(-6)}`,
      posting_ID: postingId,
      position_positionId: bidPositionId,
      employee_employeeId: userPernr,
      submissionDateTime: new Date().toISOString(),
      disposition: 'Submitted',
      aRights: Boolean(aRightsClaimed),
      bidPriority: null,
      priorityAssignedAt: null,
      priorityRun_ID: null,
      priorityRule_ID: null,
      priorityStatus: 'Pending',
      resumeFileName: normalizedFileName,
      isDeleted: false
    });
    const generatedUuid = createdBid.ID;

    // Create resume attachment record (binary uploaded separately via media stream)
    let resumeAttachmentId = null;
    if (normalizedFileName) {
      const createdAttachment = await db.create(ResumeAttachments).entries({
        bid_ID: generatedUuid,
        fileName: normalizedFileName,
        mediaType: normalizedMediaType || (normalizedFileName.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
        size: normalizedFileSize,
        storagePath: ''
      });
      resumeAttachmentId = createdAttachment.ID;
    }

    let emailPreview = { emailConfigured: false, bidId: generatedUuid };
    try {
      emailPreview = await candidateEmail.getSubmissionPreview(db, generatedUuid);
      if (emailPreview.emailConfigured) {
        await candidateEmail.logSubmissionEmail(db, emailPreview, req.user && req.user.id);
      }
    } catch (emailError) {
      LOG.error('Bid submitted, but email sending failed:', emailError);
    }

    return {
      success: true,
      message: 'Your bid has been submitted successfully.',
      bidId: generatedUuid,
      resumeAttachmentId
    };
  };
}

function onWithdrawBid(db) {
  return async (req) => {
    const { bidId } = req.data;
    if (!bidId) return req.error(400, 'Bid ID is required.');

    const userPernr = await getUserPernr(db, req);
    const { BidSubmissions } = db.entities;

    const rows = await db.read(BidSubmissions)
      .where({ ID: bidId, employee_employeeId: userPernr, isDeleted: false }).limit(1);
    if (!rows[0]) return req.error(404, 'No active bid found for this ID.');

    await db.update(BidSubmissions).set({ disposition: 'Withdrawn' }).where({ ID: bidId });
    return { success: true, message: 'Your bid has been successfully withdrawn.' };
  };
}

module.exports = {
  findBidSubmissionRestriction,
  getUserPernr,
  onCanSubmitBid,
  onSubmitBid,
  onWithdrawBid,
  resolvePostingJobCode
};
