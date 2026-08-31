'use strict';

const { selectEmailTemplate } = require('./email-template-variation');
const { renderTemplate, sendEmail } = require('./email-sending-functionality');

const BID_SUBMITTED_ACTION_TYPE = 900;
const BID_SUBMITTED_REASON_CODE = 'SUB';

function firstRow(rows) {
  return rows && rows[0] ? rows[0] : null;
}

function displayName(employee) {
  if (!employee) return '';
  const first = String(employee.legalFirstName || '').trim();
  const last = String(employee.legalLastName || '').trim();
  return [first, last].filter(Boolean).join(' ');
}

async function readOne(db, entity, where) {
  if (!entity || !where) return null;
  return firstRow(await db.read(entity).where(where).limit(1));
}

// ─── Context Building (Candidate-specific) ───────────────────────────────────

async function resolvePrimaryRequisition(db, posting) {
  const { PostingRequisitions, Requisitions } = db.entities;
  let requisitionId = posting && posting.requisition_ID || null;
  if (!requisitionId && posting && PostingRequisitions) {
    const link = await readOne(db, PostingRequisitions, { posting_ID: posting.ID, isPrimary: true, isDeleted: false });
    requisitionId = link && link.requisition_ID || null;
  }
  return requisitionId && Requisitions ? readOne(db, Requisitions, { ID: requisitionId, isDeleted: false }) : null;
}

async function buildSubmissionContext(db, bidId) {
  const { BidSubmissions, Postings, Positions, Employees, JobCodes, Locations } = db.entities;
  const bid = await readOne(db, BidSubmissions, { ID: bidId, isDeleted: false });
  if (!bid) return null;

  const posting = bid.posting_ID ? await readOne(db, Postings, { ID: bid.posting_ID, isDeleted: false }) : null;
  const requisition = posting ? await resolvePrimaryRequisition(db, posting) : null;
  const positionId = bid.position_positionId || requisition && requisition.primaryPosition_positionId || null;
  const position = positionId ? await readOne(db, Positions, { positionId, isDeleted: false }) : null;
  const employee = bid.employee_employeeId ? await readOne(db, Employees, { employeeId: bid.employee_employeeId, isDeleted: false }) : null;
  const jobCodeValue = posting && posting.jobCode_code || requisition && requisition.jobCode_code || position && position.jobCode_code || '';
  const jobCode = jobCodeValue && JobCodes ? await readOne(db, JobCodes, { code: jobCodeValue }) : null;
  const locationCode = position && position.location_code || '';
  const location = locationCode && Locations ? await readOne(db, Locations, { code: locationCode }) : null;
  const currentDate = new Date().toISOString().slice(0, 10);

  return {
    bidId: bid.ID,
    bidEventId: bid.bidEventId || '',
    employeeStatus: employee && employee.employeeStatus || '',
    employeeUnion: employee && employee.union_code || '',
    employeeHeadquarter: employee && employee.headquarter_code || '',
    employeeJobCode: employee && employee.currentJobCode_code || '',
    employeeLaborAgreementDept: employee && employee.laborAgreementDept || '',
    employeePersonnelArea: employee && employee.personnelArea || '',
    employeePersonnelSubArea: employee && employee.personnelSubArea || '',
    employeeEmploymentType: employee && employee.employmentType || '',
    employeeClass: employee && employee.employeeClass || '',
    employeeDepartment: employee && employee.department || '',
    employeeBidUnit: employee && employee.bidUnit_code || '',
    employeeWorkSchedule: employee && employee.currentWorkSchedule || '',
    employeePayScaleArea: employee && employee.payScaleArea || '',
    employeePayScaleType: employee && employee.payScaleType || '',
    employeePayScaleGroup: employee && employee.payScaleGroup || '',
    employeePayScaleLevel: employee && employee.payScaleLevel || '',
    bidDisposition: bid.disposition || '',
    bidPriority: bid.bidPriority || '',
    bidPriorityScenario: bid.priorityScenario || '',
    bidPriorityStatus: bid.priorityStatus || '',
    bidARights: bid.aRights === true ? 'TRUE' : bid.aRights === false ? 'FALSE' : '',
    requisitionStatus: requisition && requisition.status || '',
    requisitionApprovalStatus: requisition && requisition.approvalStatus || '',
    requisitionBidCode: requisition && requisition.bidCode || '',
    requisitionJobCode: requisition && requisition.jobCode_code || '',
    requisitionLaborAgreementDept: requisition && requisition.laborAgreementDept || '',
    requisitionWorkSchedule: requisition && requisition.workSchedule || '',
    requisitionVacancyReason: requisition && requisition.reasonForVacancy_code || '',
    positionStatus: position && position.status || '',
    positionUnion: position && position.union_code || '',
    positionHeadquarter: position && position.headquarter_code || '',
    positionLocation: position && position.location_code || '',
    positionJobCode: position && position.jobCode_code || '',
    positionFullTimePartTime: position && position.fullTimePartTime || '',
    positionWorkSchedule: position && position.workSchedule || '',
    positionRegularTemporary: position && position.regularTemporary || '',
    positionDepartment: position && position.department || '',
    positionPayScaleArea: position && position.payScaleArea || '',
    positionPayScaleType: position && position.payScaleType || '',
    positionPayScaleGroup: position && position.payScaleGroup || '',
    positionPayScaleLevel: position && position.payScaleLevel || '',
    postingStatus: posting && posting.status || '',
    postingLaborAgreementDept: posting && posting.laborAgreementDept || '',
    postingPriorityScenario: posting && posting.priorityScenario || '',
    bidCode: requisition && requisition.bidCode || '',
    requisitionId: requisition && requisition.requisitionId || '',
    positionId: positionId || '',
    postingJobCode: jobCodeValue,
    postingJobTitle: position && position.positionTitle || jobCode && jobCode.description || '',
    postingHeadquarterCode: position && position.headquarter_code || employee && employee.headquarter_code || '',
    postingLocation: location && location.description || locationCode,
    postingLocationCode: locationCode,
    employeeName: displayName(employee),
    employeeEmail: employee && employee.workEmail || '',
    employeeId: employee && employee.employeeId || '',
    currentDate,
    actionType: BID_SUBMITTED_ACTION_TYPE,
    actionReason: BID_SUBMITTED_REASON_CODE,
    actionReasonDescription: 'Candidate submitted bid'
  };
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Prepares and renders the bid submission email.
 * Returns rendered email data or { emailConfigured: false } if no template is mapped.
 */
async function getSubmissionPreview(db, bidId) {
  const { ApplicantActionReasons, EmailMainConfigurations } = db.entities;
  if (!ApplicantActionReasons || !EmailMainConfigurations) return { emailConfigured: false, bidId };

  const mapping = await readOne(db, ApplicantActionReasons, {
    ActionType: BID_SUBMITTED_ACTION_TYPE,
    ActionRsn: BID_SUBMITTED_REASON_CODE
  });
  if (!mapping || !mapping.EmailEnabled || !String(mapping.EmailType || '').trim()) {
    return { emailConfigured: false, bidId };
  }

  const emailType = String(mapping.EmailType).trim();
  const templates = await db.read(EmailMainConfigurations).where({ emailType, enabled: true });
  if (!templates || templates.length === 0) {
    throw Object.assign(new Error(`Email Type ${emailType} is mapped to Bid Submitted, but no enabled template exists.`), { statusCode: 409 });
  }

  const context = await buildSubmissionContext(db, bidId);
  if (!context) throw Object.assign(new Error(`Bid ${bidId} not found.`), { statusCode: 404 });

  const selection = selectEmailTemplate(templates, context, emailType);
  const template = selection.template;

  const rendered = await renderTemplate(db, template, context);

  return {
    emailConfigured: true,
    bidId,
    templateId: template.emailType,
    templateName: template.emailDescription || template.emailType,
    actionType: mapping.ActionType,
    actionReasonId: mapping.ID,
    renderedSubject: rendered.renderedSubject,
    renderedBodyHtml: rendered.renderedBodyHtml,
    renderedTo: rendered.renderedTo,
    renderedCc: rendered.renderedCc,
    renderedBcc: rendered.renderedBcc,
    variables: JSON.stringify({
      ...context,
      emailType: template.emailType,
      templateSelectionMode: selection.selectionMode,
      matchedVariationFactor: selection.matchedVariationFactor || '',
      unresolvedVariables: rendered.unresolved
    })
  };
}

/**
 * Renders and logs the bid submission email in one step.
 */
async function logSubmissionEmail(db, emailData, userId) {
  return sendEmail(db, {
    bidId: emailData.bidId,
    bidEventId: emailData.bidEventId || '',
    templateId: emailData.templateId,
    actionType: emailData.actionType,
    actionReasonId: emailData.actionReasonId,
    actionReasonCode: BID_SUBMITTED_REASON_CODE,
    actionReasonDescription: 'Candidate submitted bid',
    renderedSubject: emailData.renderedSubject,
    renderedBodyHtml: emailData.renderedBodyHtml,
    renderedTo: emailData.renderedTo,
    renderedCc: emailData.renderedCc,
    renderedBcc: emailData.renderedBcc,
    variables: emailData.variables || '{}'
  }, userId);
}

module.exports = {
  BID_SUBMITTED_ACTION_TYPE,
  BID_SUBMITTED_REASON_CODE,
  getSubmissionPreview,
  logSubmissionEmail
};
