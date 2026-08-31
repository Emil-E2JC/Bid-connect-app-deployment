'use strict';

const cds = require('@sap/cds');
const LOG = cds.log('CjbtService');
const { getDb } = require('./lib/shared/db');
const requisitionHandlers = require('./lib/handlers/requisition');
const postingHandlers = require('./lib/handlers/posting');
const bidActionHandlers = require('./lib/handlers/bid-action');
const bidExtraInfo = require('./lib/handlers/bid-extra-info');
const requisitionSearch = require('./lib/enrichment/requisition-search');
const { triggerCpiPositionUpdate, triggerCpiRequisition } = require('./lib/shared/cpi-integration');
const { selectEmailTemplate } = require('./lib/shared/email-template-variation');
const { generateOfferToken } = require('./lib/shared/offer-token');
const { renderTemplate, sendEmail, loadTemplateResources } = require('./lib/shared/email-sending-functionality');

const AWARD_COMMUNICATION_ACTION_TYPES = new Set([30, 35, 40, 45, 70]);
const ACTION_TYPE_SHARE_WITH_LEADER = 910;

// ─── Context Helpers (CJBT-specific) ─────────────────────────────────────────

function firstRow(rows) {
  return rows && rows[0] ? rows[0] : null;
}

function displayName(employee) {
  if (!employee) return '';
  const first = String(employee.legalFirstName || '').trim();
  const last = String(employee.legalLastName || '').trim();
  return [first, last].filter(Boolean).join(' ');
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toISOString().slice(0, 10);
}

function formatMoney(value) {
  if (value === null || value === undefined || value === '') return '';
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(2) : String(value);
}

function addDays(value, days) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + Number(days || 0));
  return date.toISOString().slice(0, 10);
}

function isTrueFlag(value) {
  if (value === true || value === 1) return true;
  const normalized = String(value == null ? '' : value).trim().toLowerCase();
  return normalized === '1' || normalized === '1.0' || normalized === 'true' || normalized === 'x' || normalized === 'y' || normalized === 'yes';
}

async function readOne(db, entity, where, orderBy) {
  if (!entity || !where) return null;
  let query = db.read(entity).where(where);
  if (orderBy) query = query.orderBy(orderBy);
  return firstRow(await query.limit(1));
}

// ─── CJBT Email Context Building ─────────────────────────────────────────────

async function buildEmailContext(db, bidId, mapping, template) {
  const {
    BidSubmissions, Postings, PostingRequisitions, Requisitions, Positions, Employees,
    AwardOffers, BidActions, JobCodes, Locations, VacancyReasons
  } = db.entities;

  const bid = await readOne(db, BidSubmissions, { ID: bidId });
  if (!bid) return null;
  const posting = bid.posting_ID ? await readOne(db, Postings, { ID: bid.posting_ID }) : null;
  const award = AwardOffers ? await readOne(db, AwardOffers, { bid_ID: bidId, isDeleted: false }, 'changeDateTime desc') : null;

  let requisitionKey = award && award.requisition_ID || posting && posting.requisition_ID || null;
  if (!requisitionKey && posting && PostingRequisitions) {
    const primaryLink = await readOne(db, PostingRequisitions, { posting_ID: posting.ID, isPrimary: true, isDeleted: false });
    requisitionKey = primaryLink && primaryLink.requisition_ID || null;
  }
  const requisition = requisitionKey ? await readOne(db, Requisitions, { ID: requisitionKey }) : null;
  const positionId = award && award.position_positionId || bid.position_positionId || requisition && requisition.primaryPosition_positionId || null;
  const position = positionId ? await readOne(db, Positions, { positionId }) : null;
  const employee = bid.employee_employeeId ? await readOne(db, Employees, { employeeId: bid.employee_employeeId }) : null;
  const currentSupervisor = employee && employee.supervisor_employeeId
    ? await readOne(db, Employees, { employeeId: employee.supervisor_employeeId }) : null;
  // Hiring Leader Resolution: for active requisitions, use position.manager (current).
  // For closed requisitions, use stored hiringLeader (snapshotted at close).
  const CLOSED_STATUSES = ['Closed', 'Cancelled', 'ReleasedURA'];
  const reqIsClosed = requisition && CLOSED_STATUSES.includes(requisition.status);
  const effectiveHiringLeaderId = reqIsClosed
    ? (requisition && requisition.hiringLeader_employeeId)
    : (position && position.manager_employeeId || requisition && requisition.hiringLeader_employeeId);
  const hiringSupervisor = effectiveHiringLeaderId
    ? await readOne(db, Employees, { employeeId: effectiveHiringLeaderId }) : null;
  const staffingConsultant = requisition && requisition.staffingConsultant_employeeId
    ? await readOne(db, Employees, { employeeId: requisition.staffingConsultant_employeeId }) : null;
  const currentPosition = employee && employee.currentPosition_positionId
    ? await readOne(db, Positions, { positionId: employee.currentPosition_positionId }) : null;

  const jobCodeValue = posting && posting.jobCode_code || requisition && requisition.jobCode_code || position && position.jobCode_code || '';
  const jobCode = jobCodeValue && JobCodes ? await readOne(db, JobCodes, { code: jobCodeValue }) : null;
  const locationCode = position && position.location_code || '';
  const location = locationCode && Locations ? await readOne(db, Locations, { code: locationCode }) : null;
  const headquarterCode = position && position.headquarter_code || employee && employee.headquarter_code || '';
  const latestAction = BidActions ? await readOne(db, BidActions, { bid_ID: bidId }, 'changeDateTime desc') : null;
  const vacancy = requisition && requisition.reasonForVacancy_code && VacancyReasons
    ? await readOne(db, VacancyReasons, { code: requisition.reasonForVacancy_code }) : null;

  const currentDate = new Date().toISOString().slice(0, 10);
  const employeeSeniorityDate = employee && (employee.adjustedServiceDate || employee.originalHireDate || employee.hireDate) || '';
  const actionDate = latestAction && latestAction.changeDateTime || bid.lastActionDate || '';
  const reportDate = award && award.reportDate || '';
  const postingBegin = posting && posting.beginDate || '';
  const startDate = reportDate || postingBegin;
  const requirements = requisition && (requisition.requirements || requisition.desiredQualifications) || position && position.desiredQualifications || '';
  const postingDepartment = position && position.department || requisition && requisition.laborAgreementDept || '';
  const currentJobTitle = currentPosition && currentPosition.positionTitle || employee && employee.currentJobCode_code || '';
  const actionNotes = award && award.notes || latestAction && latestAction.notes || '';
  const followUpWait = template && Number(template.followUpWait || 0) || 0;

  const context = {
    bidId: bid.ID || bidId,
    bidEventId: bid.bidEventId || '',
    employeeStatus: employee && employee.employeeStatus || '',
    employeeUnion: employee && employee.union_code || '',
    employeeHeadquarter: employee && employee.headquarter_code || '',
    employeeLaborAgreementDept: employee && employee.laborAgreementDept || '',
    employeePersonnelArea: employee && employee.personnelArea || '',
    employeePersonnelSubArea: employee && employee.personnelSubArea || '',
    employeeEmploymentType: employee && employee.employmentType || '',
    employeeClass: employee && employee.employeeClass || '',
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
    actionType: mapping && mapping.ActionType || null,
    actionReasonId: mapping && mapping.ID || null,
    actionReason: mapping && mapping.ActionRsn || '',
    actionReasonDescription: mapping && mapping.ActionRsnDesc || '',
    actionDate: formatDate(actionDate),
    bidCode: requisition && requisition.bidCode || '',
    classALicense: position && position.classALicense === true || requisition && requisition.classALicense === true ? 'Required' : 'Not Required',
    awardNotes: actionNotes,
    contractSection: award && award.contractSection || '',
    currentSupervisorName: displayName(currentSupervisor),
    currentSupervisorEmail: currentSupervisor && currentSupervisor.workEmail || '',
    currentDate,
    employeeDepartment: employee && employee.department || '',
    employeeJobCode: employee && employee.currentJobCode_code || '',
    reportDate: formatDate(reportDate),
    employeeLocation: employee && employee.location_code || '',
    employeeSeniorityDate: formatDate(employeeSeniorityDate),
    followUpDate: addDays(currentDate, followUpWait),
    postingHeadquarterCode: headquarterCode,
    hireDate: formatDate(employee && employee.hireDate),
    hiringSupervisorName: displayName(hiringSupervisor),
    hiringSupervisorEmail: hiringSupervisor && hiringSupervisor.workEmail || '',
    postingJobCode: jobCodeValue,
    postingJobTitle: position && position.positionTitle || jobCode && jobCode.description || '',
    postingLocation: location && location.description || locationCode,
    postingLocationCode: locationCode,
    newPayRate: formatMoney(award && award.payRate),
    organizationName: position && (position.company || position.businessUnit) || employee && (employee.company || employee.businessUnit) || '',
    employeeEmail: employee && employee.workEmail || '',
    employeeWorkEmail: employee && employee.workEmail || '',
    employeePersonalEmail: employee && employee.personalEmail || '',
    awardOfferEmailType: 'WORK',
    awardOfferEmailTo: employee && employee.workEmail || award && award.offerEmailTo || '',
    employeeId: employee && employee.employeeId || '',
    employeeHeadquarter: employee && employee.headquarter_code || '',
    employeeCurrentJobTitle: currentJobTitle,
    employeeName: displayName(employee),
    positionId: position && position.positionId || positionId || '',
    postingFullTimePartTime: position && position.fullTimePartTime || '',
    awardDate: formatDate(award && (award.allocatedAt || award.changeDateTime)),
    postingDepartment,
    requirements,
    requisitionId: requisition && requisition.requisitionId || '',
    startDate: formatDate(startDate),
    workSchedule: requisition && requisition.workSchedule || position && position.workSchedule || '',
    staffingConsultantName: displayName(staffingConsultant),
    staffingConsultantEmail: staffingConsultant && staffingConsultant.workEmail || '',
    vacancyReason: vacancy && vacancy.description || requisition && requisition.reason || '',
    pointOfAssembly: requisition && requisition.pointOfAssembly || '',
    desiredQualifications: requisition && requisition.desiredQualifications || position && position.desiredQualifications || '',
    overDriverVehicleRatio: requisition && requisition.overDriverVehicleRatio || '',
    awardEventReason: award && award.eventReason || '',
    controlDate: formatDate(posting && (posting.endDate || posting.postingCloseDateTime)),
    acceptOfferUrl: '',
    declineOfferUrl: ''
  };

  // Generate signed offer response URLs for Action 30
  // APP_ROUTER_URL should be the Work Zone app URL including the intent and trailing '&'
  // e.g. https://pge-workstream-dev-e61dbbdd-e7.workzonehr.cfapps.us11.hana.ondemand.com/site#BidConnectCandidate-worklist&
  if (Number(mapping && mapping.ActionType) === 30 && bid) {
    let baseUrl = process.env.APP_ROUTER_URL || '';
    if (!baseUrl && process.env.VCAP_APPLICATION) {
      try {
        const vcap = JSON.parse(process.env.VCAP_APPLICATION);
        if (vcap.uris && vcap.uris[0]) {
          baseUrl = `https://${vcap.uris[0]}`;
        }
      } catch (e) { /* ignore parse errors */ }
    }
    if (!baseUrl) baseUrl = 'http://localhost:5005/#';

    const acceptToken = generateOfferToken({
      bidId: bid.ID || bidId,
      decision: 'Accepted'
    });
    const declineToken = generateOfferToken({
      bidId: bid.ID || bidId,
      decision: 'Declined'
    });

    context.acceptOfferUrl = `${baseUrl}/offer-response?token=${encodeURIComponent(acceptToken)}`;
    context.declineOfferUrl = `${baseUrl}/offer-response?token=${encodeURIComponent(declineToken)}`;
  }

  return context;
}

// ─── Service Implementation ──────────────────────────────────────────────────

module.exports = cds.service.impl(async function () {
  const db = await getDb();
  const { Requisitions, BidSubmissions, AwardEvents, AwardEventReasons,ApprovalStatusPicklist,RequisitionStatusPicklist } = this.entities;

  // ─── READ: Generic delegation for @cds.persistence.skip entities ───────────
  // AwardEvents / AwardEventReasons are projections over one shared PicklistValues
  // entity. Delegating their service query directly to the remote DB service loses
  // the projection's WHERE clause, which can mix Bidder Instructions, Events, and
  // Event Reasons in the same dropdown. Keep those two reads explicitly scoped.
  this.on('READ', '*', async (req, next) => {
    if (req.target === Requisitions || 
      req.target === AwardEvents || 
      req.target === AwardEventReasons ||
     req.target === RequisitionStatusPicklist || req.target=== ApprovalStatusPicklist
    ) return next();
    return db.run(req.query);
  });

  const readAwardPicklist = async (tableName) => {
    const { PicklistValues } = db.entities;
    if (!PicklistValues) return [];
    const rows = await db.read(PicklistValues)
      .columns('ID', 'code', 'description', 'parentCode', 'isActive')
      .where({ tableName });
    return (rows || [])
      .filter((row) => isTrueFlag(row.isActive) && String(row.code || '').trim())
      .map((row) => ({
        ID: row.ID,
        code: String(row.code || '').trim(),
        description: String(row.description || '').trim(),
        parentCode: String(row.parentCode || '').trim()
      }))
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  };

  this.on('READ', AwardEvents, async () => readAwardPicklist('AWARD_EVENT'));
  this.on('READ', AwardEventReasons, async () => readAwardPicklist('AWARD_EVENT_REASON'));

  // ─── Fixed picklist values for filter bar dropdowns ────────────────────────
  this.on('READ', 'RequisitionStatusPicklist', () => [
    { code: 'Draft' }, { code: 'Submitted' }, 
    { code: 'Approved' }, { code: 'Rejected' }, { code: 'Open' },
    { code: 'Closed' }, { code: 'Hold' }, { code: 'ReleasedURA' }, { code: 'Cancelled' }
  ]);
  this.on('READ', 'ApprovalStatusPicklist', () => [
    { code: 'Pending' }, { code: 'Approved' }, { code: 'Rejected' }
    
  ]);

  // ─── READ: Requisitions (enrichment + virtual counts + navigation) ─────────
  this.on('READ', Requisitions, requisitionSearch.onReadRequisitions(db));

  // ─── Requisition Actions ───────────────────────────────────────────────────
  this.on('saveRequisition', Requisitions, requisitionHandlers.onSave(db));
  this.on('updateRequisitionBidCode', Requisitions, requisitionHandlers.onUpdateBidCode(db));
  this.on('getEligibleBidCodes', Requisitions, requisitionHandlers.onGetEligibleBidCodes(db));
  this.on('sendToApproval', Requisitions, requisitionHandlers.onSendToApproval(db));
  this.on('cancelRequisition', Requisitions, requisitionHandlers.onCancel(db));

  // ─── Posting Actions ───────────────────────────────────────────────────────
  this.on('validatePostingSelection', postingHandlers.onValidateSelection(db));
  this.on('createPosting', postingHandlers.onCreate(db));
  this.on('updatePosting', postingHandlers.onUpdate(db));
  this.on('cancelPosting', postingHandlers.onCancel(db));

  // ─── Bid Actions ───────────────────────────────────────────────────────────
  this.on('getAvailableBidActionOptions', bidActionHandlers.onGetOptions(db));
  this.on('getAvailableAwardRequisitions', bidActionHandlers.onGetAwardRequisitions(db));
  this.on('getAvailableAwardHeadquarters', bidActionHandlers.onGetAwardHeadquarters(db));
  this.on('submitAction', BidSubmissions, bidActionHandlers.onSubmitAction(db));
  this.on('saveAwardOffer', BidSubmissions, bidActionHandlers.onSaveAwardOffer(db));

  // ─── Bidder Detail ─────────────────────────────────────────────────────────
  this.on('getBidExtraInfo', bidExtraInfo.onGetBidExtraInfo(db));

  // ─── TEST ONLY: delete before production ─────────────────────────────────
  this.on('_testCpiPositionUpdate', async (req) => {
    const { bidId } = req.data;
    if (!bidId) return req.error(400, 'bidId is required.');
    const { AwardOffers } = db.entities;
    const awardRows = await db.read(AwardOffers)
      .where({ bid_ID: bidId, isDeleted: false })
      .orderBy('changeDateTime desc').limit(1);
    const award = awardRows && awardRows[0];
    if (!award) return req.error(404, 'No award found for this bid.');
    const result = await triggerCpiPositionUpdate({ db, bidId, award });
    return JSON.stringify(result);
  });

  this.on('_testCpiRequisition', async (req) => {
    const { bidId } = req.data;
    if (!bidId) return req.error(400, 'bidId is required.');
    const { AwardOffers } = db.entities;
    const awardRows = await db.read(AwardOffers)
      .where({ bid_ID: bidId, isDeleted: false })
      .orderBy('changeDateTime desc').limit(1);
    const award = awardRows && awardRows[0];
    if (!award) return req.error(404, 'No award found for this bid.');
    const result = await triggerCpiRequisition({ db, bidId, award });
    return JSON.stringify(result);
  });

  // ─── TEST: Assessment Eligibility ──────────────────────────────────────────
  this.on('_testAssessmentEligibility', async (req) => {
    const { _testfetchAssessments } = require('./lib/shared/assessment-service');
    const results = await _testfetchAssessments();
    return JSON.stringify({ resultCount: results.length, results }, null, 2);
  });

  this.on('_testAssessmentMetadata', async (req) => {
    const { _testfetchMetadata } = require('./lib/shared/assessment-service');
    const metadata = await _testfetchMetadata();
    return metadata;
  });

  // ─── TEST: Positive Discipline (CPI) ───────────────────────────────────────
  // Hardcode/pass LAN IDs (comma-separated) to trigger a live CPI call.
  // Example: /odata/v4/cjbt/_testPositiveDiscipline
  //   { "lanIds": "AMFG,AWD7,AVE2", "postingDate": "2025-08-01" }
  this.on('_testPositiveDiscipline', async (req) => {
    const { fetchPositiveDiscipline } = require('./lib/shared/cpi-integration');
    const lanIds = String(req.data.lanIds || 'AMFG,AWD7,AVE2');
    const postingDate = String(req.data.postingDate || '').trim() || undefined;
    const results = await fetchPositiveDiscipline(lanIds, postingDate);
    return JSON.stringify({ lanIds, postingDate: postingDate || null, resultCount: results.length, results }, null, 2);
  });

  // ─── TEST: Resolve CPI destination (diagnostic) ────────────────────────────
  // Reports whether the CPI destination is found and whether a token was
  // obtained — isolates destination/token issues from the API call itself.
  this.on('_testResolveCpiDestination', async (req) => {
    const { _testResolveCpiDestination } = require('./lib/shared/cpi-integration');
    const result = await _testResolveCpiDestination();
    return JSON.stringify(result, null, 2);
  });

  // ─── Email Preview ─────────────────────────────────────────────────────────
  this.on('getEmailPreview', async (req) => {
    const { request } = req.data;
    try {
      const actionType = Number(request.action);
      const reasonId = Number(request.reason);
      // Sharing a Bid with the Hiring Leader is a visibility/governance action only.
      // It must not trigger the staffing communication preview pipeline.
      if (actionType === ACTION_TYPE_SHARE_WITH_LEADER) {
        return { emailConfigured: false, bidId: request.bidId };
      }
      const { ApplicantActionReasons, EmailMainConfigurations } = db.entities;
      const reasonRows = await db.read(ApplicantActionReasons)
        .where({ ID: reasonId, ActionType: actionType }).limit(1);
      const mapping = reasonRows && reasonRows[0] ? reasonRows[0] : null;

      if (!mapping || !mapping.EmailEnabled || !String(mapping.EmailType || '').trim()) {
        return { emailConfigured: false, bidId: request.bidId };
      }

      const emailType = String(mapping.EmailType).trim();
      const templates = await db.read(EmailMainConfigurations)
        .where({ emailType, enabled: true });
      if (!templates || templates.length === 0) {
        return req.error(409, `Email Type ${mapping.EmailType} is mapped to Action/Reason ${actionType}/${reasonId}, but no enabled Main Config record exists.`);
      }

      const context = await buildEmailContext(db, request.bidId, mapping, null);
      if (!context) return req.error(404, `Bid ${request.bidId} not found`);

      const selection = selectEmailTemplate(templates, context, emailType);
      const template = selection.template;
      context.followUpDate = addDays(context.currentDate, Number(template.followUpWait || 0));

      // Render using shared module
      const resources = await loadTemplateResources(db);
      const rendered = await renderTemplate(db, template, context, resources);

      // Append Accept/Reject buttons for Offer actions (ActionType 30)
      if (Number(actionType) === 30 && context.acceptOfferUrl && context.declineOfferUrl) {
        const buttonHtml = `
<div style="margin-top:24px;padding-top:16px;border-top:1px solid #e0e0e0;text-align:center;">
  <p style="font-size:14px;color:#333;margin-bottom:16px;">Please respond to this offer:</p>
  <a href="${context.acceptOfferUrl}" style="display:inline-block;padding:12px 32px;margin:0 8px;background-color:#2e7d32;color:#ffffff;text-decoration:none;border-radius:4px;font-size:14px;font-weight:bold;">Accept Offer</a>
  <a href="${context.declineOfferUrl}" style="display:inline-block;padding:12px 32px;margin:0 8px;background-color:#c62828;color:#ffffff;text-decoration:none;border-radius:4px;font-size:14px;font-weight:bold;">Decline Offer</a>
</div>`;
        rendered.renderedBodyHtml += buttonHtml;
      }

      // Award communication override: always use bidder's work email as recipient
      const isAwardCommunication = AWARD_COMMUNICATION_ACTION_TYPES.has(Number(actionType));
      const awardWorkEmail = String(context.employeeWorkEmail || '').trim();
      if (isAwardCommunication && !awardWorkEmail) {
        return req.error(409, 'The bidder does not have a Work Email address. Award/offer communication cannot be prepared.');
      }
      const renderedTo = isAwardCommunication ? awardWorkEmail : rendered.renderedTo;

      const communicationMode = String(mapping.EmailMode || 'REVIEW').trim().toUpperCase() === 'AUTO' ? 'AUTO' : 'REVIEW';

      return {
        emailConfigured: true,
        bidId: request.bidId,
        templateId: template.emailType,
        templateName: template.emailDescription || template.emailType,
        communicationMode,
        renderedSubject: rendered.renderedSubject,
        renderedBodyHtml: rendered.renderedBodyHtml,
        renderedTo,
        renderedCc: rendered.renderedCc,
        renderedBcc: rendered.renderedBcc,
        variables: JSON.stringify({
          ...context,
          emailType: template.emailType,
          templateSelectionMode: selection.selectionMode,
          matchedVariationFactor: selection.matchedVariationFactor || '',
          unresolvedVariables: rendered.unresolved
        }),
        originalTemplate: { subject: template.subject || '', bodyHtml: template.body || '', toRecipients: template.emTo || '' }
      };
    } catch (error) {
      LOG.error('getEmailPreview failed:', error);
      return req.error(error.statusCode || 500, error.message);
    }
  });

  // ─── Email Send ────────────────────────────────────────────────────────────
  this.on('sendEmailCustom', async (req) => {
    const { request } = req.data;
    try {
      // Resolve bid event ID for logging
      const { BidSubmissions, ApplicantActionReasons } = db.entities;
      const bidRows = request.bidId && BidSubmissions
        ? await db.read(BidSubmissions).columns('ID', 'bidEventId').where({ ID: request.bidId }).limit(1)
        : [];
      const reasonRows = request.actionReasonId && ApplicantActionReasons
        ? await db.read(ApplicantActionReasons).where({ ID: Number(request.actionReasonId) }).limit(1)
        : [];
      const reason = reasonRows && reasonRows[0] ? reasonRows[0] : {};
      const userId = req && req.user && req.user.id ? req.user.id : 'anonymous';

      const result = await sendEmail(db, {
        bidId: request.bidId,
        bidEventId: bidRows && bidRows[0] ? bidRows[0].bidEventId : null,
        templateId: request.templateId,
        actionType: request.actionType,
        actionReasonId: request.actionReasonId,
        actionReasonCode: reason.ActionRsn || null,
        actionReasonDescription: reason.ActionRsnDesc || null,
        renderedSubject: request.renderedSubject,
        renderedBodyHtml: request.renderedBodyHtml,
        renderedTo: request.renderedTo,
        renderedCc: request.renderedCc,
        renderedBcc: request.renderedBcc,
        variables: request.variables || '{}'
      }, userId);

      return {
        success: true,
        messageId: result.messageId,
        message: result.message || `Email processed for ${request.renderedTo}.`,
        bidId: request.bidId
      };
    } catch (error) {
      LOG.error('Error in sendEmailCustom:', error);
      return req.error(500, error.message);
    }
  });

  // ─── Resume Download ───────────────────────────────────────────────────────
  this.on('downloadResume', async (req) => {
    const { bidId } = req.data;
    if (!bidId) return req.error(400, 'Bid ID is required.');

    const { BidSubmissions, ResumeAttachments } = db.entities;
    const bidRows = await db.read(BidSubmissions)
      .columns('ID', 'resumeFileName')
      .where({ ID: bidId })
      .limit(1);
    const bid = bidRows && bidRows[0];
    if (!bid) return req.error(404, 'Bid not found.');

    const resumeRows = await db.read(ResumeAttachments)
      .columns('fileName', 'mediaType', 'storagePath')
      .where({ bid_ID: bidId })
      .limit(1);
    const resume = resumeRows && resumeRows[0];
    const fileName = (resume && resume.fileName) || bid.resumeFileName || '';
    if (!fileName) return req.error(404, 'No resume attached to this bid.');

    const storagePath = (resume && resume.storagePath) || '';
    if (!storagePath || !/^\d+$/.test(storagePath)) {
      return req.error(404, 'Resume content is not available for download.');
    }

    const { downloadDocument } = require('./lib/shared/document-store');
    const result = await downloadDocument(storagePath);
    if (!result.success) {
      LOG.error('Resume download from OpenText failed:', result.message);
      return req.error(500, 'Failed to retrieve resume from storage.');
    }

    const mediaType = result.contentType || (resume && resume.mediaType) || 'application/octet-stream';
    return { fileName, mediaType, contentBase64: result.content.toString('base64') };
  });
});
