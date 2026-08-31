'use strict';

const cds = require('@sap/cds');
const { getDb } = require('./lib/shared/db');
const { verifyOfferToken } = require('./lib/shared/offer-token');

module.exports = cds.service.impl(async function () {

  const db = await getDb();
  const { Requisitions } = this.entities;

  // READ delegation for @cds.persistence.skip entity. Any person name exposed
  // as one display field is normalized to legal First Name + Last Name.
  this.on('READ', Requisitions, async (req) => {
    const result = await db.run(req.query);
    const rows = Array.isArray(result) ? result : result ? [result] : [];
    const requisitionIds = [...new Set(rows.map(row => row.ID).filter(Boolean))];
    if (requisitionIds.length === 0) return result;

    const { Requisitions: dbRequisitions, Employees, Positions } = db.entities;
    const requisitionRows = await db.read(dbRequisitions)
      .columns('ID', 'hiringLeader_employeeId', 'primaryPosition_positionId', 'status')
      .where({ ID: { in: requisitionIds } });

    // Resolve position managers for active requisitions
    const positionIds = [...new Set(requisitionRows.map(r => r.primaryPosition_positionId).filter(Boolean))];
    const positionRows = positionIds.length > 0
      ? await db.read(Positions).columns('positionId', 'manager_employeeId').where({ positionId: { in: positionIds } })
      : [];
    const posById = new Map(positionRows.map(p => [p.positionId, p]));

    // Hiring Leader Resolution: active = position.manager, closed = stored hiringLeader
    const CLOSED_STATUSES = ['Closed', 'Cancelled', 'ReleasedURA'];
    const leaderByReq = new Map();
    for (const row of requisitionRows) {
      const isClosed = CLOSED_STATUSES.includes(row.status);
      const pos = posById.get(row.primaryPosition_positionId);
      const leaderId = isClosed
        ? (row.hiringLeader_employeeId || (pos && pos.manager_employeeId))
        : ((pos && pos.manager_employeeId) || row.hiringLeader_employeeId);
      leaderByReq.set(row.ID, leaderId);
    }

    const employeeIds = [...new Set([...leaderByReq.values()].filter(Boolean))];
    const employees = employeeIds.length > 0
      ? await db.read(Employees).columns('employeeId', 'legalFirstName', 'legalLastName').where({ employeeId: { in: employeeIds } })
      : [];
    const employeeById = new Map(employees.map(row => [row.employeeId, row]));

    rows.forEach(row => {
      const leaderId = leaderByReq.get(row.ID) || row.hiringLeaderId;
      const leader = employeeById.get(leaderId);
      const legalName = leader ? [leader.legalFirstName, leader.legalLastName].filter(Boolean).join(' ').trim() : '';
      if (legalName) row.hiringLeaderName = legalName;
    });
    return result;
  });

  // ─── Offer Response (GET-able CDS function, called from email link) ────────
  // GET /api/workflow/offerResponse(token='<signed-token>')
  this.on('offerResponse', async (req) => {
    const token = req.data.token;
    const result = verifyOfferToken(token);

    if (!result.valid) {
      return req.error(400, result.error || 'Invalid or expired token.');
    }

    const { bidId, decision } = result.payload;
    const { BidSubmissions, AwardOffers } = db.entities;

    // Verify bid exists
    const bidRows = await db.read(BidSubmissions)
      .columns('ID', 'disposition')
      .where({ ID: bidId, isDeleted: false })
      .limit(1);
    const bid = bidRows && bidRows[0];

    if (!bid) {
      return req.error(404, 'Bid not found.');
    }

    // Check if already responded
    if (bid.disposition === 'Awarded' || bid.disposition === 'Declined') {
      return {
        success: false,
        message: `This offer has already been ${bid.disposition.toLowerCase()}. No further action is needed.`,
        bidDisposition: bid.disposition
      };
    }

    const isAccepted = decision === 'Accepted';
    const now = new Date().toISOString();
    const ACTION_TYPE_OFFER_ACCEPTED = 930;
    const ACTION_TYPE_OFFER_DECLINED = 940;

    // Update bid disposition and record last action
    await db.update(BidSubmissions)
      .set({
        disposition: isAccepted ? 'Awarded' : 'Declined',
        lastAction_ID: isAccepted ? ACTION_TYPE_OFFER_ACCEPTED : ACTION_TYPE_OFFER_DECLINED,
        lastActionDate: now
      })
      .where({ ID: bidId });

    // Update AwardOffers status for this bid
    const awardRows = await db.read(AwardOffers)
      .columns('ID', 'status')
      .where({ bid_ID: bidId, isDeleted: false })
      .limit(1);
    const award = awardRows && awardRows[0];

    if (award) {
      await db.update(AwardOffers)
        .set({
          status: isAccepted ? 'Accepted' : 'Declined',
          changeDateTime: now,
          changedBy: (req.user && req.user.id) || 'OFFER_RESPONSE'
        })
        .where({ ID: award.ID });
    }

    return {
      success: true,
      message: isAccepted
        ? 'Thank you! You have accepted the offer.'
        : 'You have declined the offer.',
      awardStatus: isAccepted ? 'Accepted' : 'Declined',
      bidDisposition: isAccepted ? 'Awarded' : 'Declined'
    };
  });

  /**
   * Bound Action:
   * POST /api/workflow/Requisitions(<ID>)/WorkflowService.approve
   */
  this.on('approve', Requisitions, async (req) => {

    const { decision, approver, remarks } = req.data;
    const requisitionId = req.params[0].ID;

    if (!requisitionId) {
      return req.error(400, 'Requisition ID is required.');
    }

    const normalizedDecision = String(decision || '').trim().toLowerCase();

    const isApproved =
      normalizedDecision === 'approved' ||
      normalizedDecision === 'approve';

    const isRejected =
      normalizedDecision === 'rejected' ||
      normalizedDecision === 'reject';

    if (!isApproved && !isRejected) {
      return req.error(
        400,
        'Decision must be "Approved" or "Rejected".'
      );
    }

    if (!approver) {
      return req.error(400, 'Approver is required.');
    }

    const {
      Requisitions: dbRequisitions,
      Employees: dbEmployees
    } = db.entities;

    const requisition = await db.read(dbRequisitions)
      .columns(
        'ID',
        'requisitionId',
        'status',
        'approvalStatus',
        'hiringLeader_employeeId'
      )
      .where({
        ID: requisitionId,
        isDeleted: false
      })
      .limit(1)
      .then(rows => rows?.[0]);

    if (!requisition) {
      return req.error(404, 'Requisition not found.');
    }

    if (
      requisition.status !== 'Submitted' ||
      requisition.approvalStatus !== 'Pending'
    ) {
      return req.error(
        409,
        `Requisition ${
          requisition.requisitionId || requisitionId
        } is not pending approval (Status: ${
          requisition.status
        }, Approval: ${
          requisition.approvalStatus
        }).`
      );
    }

    const approverRecord = await db.read(dbEmployees)
      .where({ workEmail: approver })
      .limit(1)
      .then(rows => rows?.[0]);

    if (!approverRecord) {
      return req.error(404, 'Approver not found.');
    }

    const approverId = approverRecord.employeeId;

    // Authorization: the approver must be the designated approver for this
    // Requisition, i.e. the supervisor of the Requisition's hiring leader
    // (matching how sendToApproval routed the approval to SBPA).
    const hiringLeaderId = requisition.hiringLeader_employeeId;
    if (!hiringLeaderId) {
      return req.error(409, 'Requisition has no hiring leader; approver cannot be verified.');
    }
    const hiringLeader = await db.read(dbEmployees)
      .columns('employeeId', 'supervisor_employeeId')
      .where({ employeeId: hiringLeaderId })
      .limit(1)
      .then(rows => rows?.[0]);
    const designatedApproverId = hiringLeader && hiringLeader.supervisor_employeeId;
    if (!designatedApproverId) {
      return req.error(409, 'No designated approver is configured for this Requisition.');
    }
    if (String(designatedApproverId) !== String(approverId)) {
      return req.error(403, 'You are not authorized to approve or reject this Requisition. Only the designated approver may act on it.');
    }
    const now = new Date().toISOString();

    if (isApproved) {

      await db.update(dbRequisitions)
        .set({
          status: 'Open',
          approvalStatus: 'Approved',
          requisitionStatusCode: 1,
          requisitionStatusReasonCode: '91',
          approvedBy_employeeId: approverId,
          approvedAt: now
        })
        .where({ ID: requisitionId });

      return {
        success: true,
        message: `Requisition ${
          requisition.requisitionId || requisitionId
        } has been approved.`,
        requisitionId:
          requisition.requisitionId || requisitionId,
        status: 'Open',
        approvalStatus: 'Approved'
      };
    }

    await db.update(dbRequisitions)
      .set({
        status: 'Draft',
        approvalStatus: 'Rejected',
        approvedBy_employeeId: approverId,
        rejectedAt: now
      })
      .where({ ID: requisitionId });

    return {
      success: true,
      message: `Requisition ${
        requisition.requisitionId || requisitionId
      } has been rejected.`,
      requisitionId:
        requisition.requisitionId || requisitionId,
      status: 'Draft',
      approvalStatus: 'Rejected'
    };

  });

});
