
namespace htr.e0006.bidconnect.workflow;

using {
  htr.e0006.bidconnect.service.BidConnectDataService as db
} from './external/BidConnectExternalService';

@path: '/api/workflow'
service WorkflowService {

  @readonly
  entity Requisitions as projection on db.Requisitions {
    key ID,

    requisitionId,
    status,
    approvalStatus,
    postingDescription,
    desiredQualifications,
    workSchedule,
    bidCode,
    submittedAt,

    jobCode.code                    as jobCode,
    jobCode.description             as jobTitle,

    hiringLeader.employeeId         as hiringLeaderId,
    hiringLeader.legalFirstName     as hiringLeaderName,
    hiringLeader.workEmail          as hiringLeaderEmail,

    primaryPosition.positionId      as positionId,
    primaryPosition.positionTitle   as positionTitle,

    primaryPosition.headquarter.description as headquarters,
    primaryPosition.location.description    as location,
    primaryPosition.union.description       as unionDescription

  } actions {

    action approve(
      decision : String(10),
      approver : String(100),
      remarks  : String(200)
    ) returns {
      success        : Boolean;
      message        : String(500);
      requisitionId  : String(30);
      status         : String(30);
      approvalStatus : String(20);
    };

  };

  // ─── Offer Response (called from email button click via GET) ───────────────
  // SSO-protected: user must be authenticated. The App Router handles login redirect.
  function offerResponse(
    token : String(2000)
  ) returns {
    success     : Boolean;
    message     : String(500);
    awardStatus : String(30);
  };

}