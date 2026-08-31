namespace htr.e0006.bidconnect.leader;

using { htr.e0006.bidconnect.service.BidConnectDataService as db } from './external/BidConnectExternalService';

// @requires: ['Leader', 'Admin']
service LeaderService @(path: '/odata/v4/leader') {

  entity EligiblePositions as projection on db.Positions {
    key positionId,
        positionTitle,
        status,
        regularTemporary,
        fullTimePartTime,
        targetFillDate,
        workSchedule,
        virtual reasonForVacancy      : String(120),
        postingDescription,
        desiredQualifications,
        virtual flexibleLocationsCsv   : String(200),
        jobCode,
        jobCode.code                  as jobCodeId,
        jobCode.description           as jobTitle,
        headquarter,
        headquarter.code              as headquarterCode,
        headquarter.description       as headquarterName,
        union,
        union.code                    as unionCode,
        union.description             as unionDescription,
        location,
        location.code                 as locationCode,
        location.description          as locationDescription,
        manager,
        virtual managerName           : String(160),
        incumbent,
        virtual incumbentName         : String(160),
        virtual requisitionId          : String(30),
        virtual requisitionStatus      : String(30),
        virtual requisitionApprovalStatus : String(30),
        virtual requisitionKey         : UUID,
        virtual requisitionUrl         : String(500),
        virtual hasRequisition         : Boolean default false,
        virtual reviewBiddersCount     : Integer default 0
  };

  @readonly entity RequisitionStatuses as projection on db.RequisitionStatuses;
  @readonly entity RequisitionStatusReasons as projection on db.RequisitionStatusReasons;
  @readonly entity AwardDispositions as projection on db.AwardDispositions;
  @readonly entity HowFilledOptions as projection on db.HowFilledOptions;

  entity Requisitions as projection on db.Requisitions {
    *,
    virtual managerName                         : String(160),
    virtual requisitionHeaderStatus             : String(200),
    virtual requisitionStatusDescription        : String(80),
    virtual requisitionStatusReasonDescription  : String(120),
    virtual awardDispositionDescription         : String(80),
    virtual howFilledDescription                : String(120),
    virtual jobLevelDescription                 : String(255),
    virtual reviewBiddersCount                  : Integer default 0
  } actions {
    // Save as Draft — keeps status 'Draft'
    action saveRequisition(
        reasonForVacancy      : String(120),
        postingDescription    : String(200),
        desiredQualifications : String(200),
        flexibleLocationsCsv  : String(200),
        workSchedule          : String(200),
        bidCode               : String(40)
    ) returns {
        success        : Boolean;
        message        : String;
        requisitionKey : UUID;
    };

    // Send to Approval — sets status to 'Submitted'
    action sendToApproval(
        reasonForVacancy      : String(120),
        postingDescription    : String(200),
        desiredQualifications : String(200),
        flexibleLocationsCsv  : String(200),
        workSchedule          : String(200),
        bidCode               : String(40)
    ) returns {
        success        : Boolean;
        message        : String;
        requisitionKey : UUID;
    };


    action getEligibleBidCodes() returns {
        suggestedBidCode : String(40);
        candidateCount   : Integer;
        returnedCount    : Integer;
        matchLevel       : String(20);
        message          : String(500);
        candidatesJson   : LargeString;
    };

    // Discard — permanently removes an unsubmitted draft created in this flow
    action discardRequisition() returns {
        success : Boolean;
        message : String;
    };
  };

  @readonly
  entity Unions as projection on db.Unions;

  @readonly
  entity VacancyReasons as projection on db.VacancyReasons;

  @readonly
  entity JobCodes as projection on db.JobCodes;

  @readonly
  @cds.redirection.target
  entity Locations as projection on db.Locations {
    key code,
        description
  };

  @readonly
  @cds.redirection.target: false
  entity Headquarters as projection on db.Headquarters { key code, description as name };
  
  entity RequisitionFlexibleLocations as projection on db.RequisitionFlexibleLocations;

  @readonly entity EmployeeSnapshots as projection on db.EmployeeSnapshots;
  @readonly entity PostingPositionSnapshots as projection on db.PostingPositionSnapshots;

  action createRequisition(positionId: String(40)) returns {
    success: Boolean;
    message: String;
    requisitionId: String;
  };

  action createDraftRequisitions(
    positionIdsCsv      : String(4000),
    reasonForVacancy    : String(120),
    flexibleLocationsCsv: String(200),
    workSchedule        : String(200)
  ) returns {
    success           : Boolean;
    message           : String;
    createdCount      : Integer;
    requisitionIdsCsv : String(4000);
  };

  entity DraftInitWorkspace {
    key ID            : UUID;
        positionId    : String(40);
        requisitionId : String(40);
  }

  // Bids explicitly shared by Staffing for Hiring Leader review.
  // Only the limited review fields below are exposed to the Leader UI.
  @readonly
  @cds.persistence.skip: true
  entity LeaderReviewBids {
    key ID                : UUID;
        requisition_ID    : UUID;
        postingId         : String(30);
        bidderName        : String(200);
        employeeId        : String(20);
        jobTitle          : String(200);
        headquarters      : String(200);
        submissionDateTime: Timestamp;
        resumeFileName    : String(255);
        resumeUrl         : String(500);
        leaderFeedback    : String(30);
  }

  action submitBidFeedback(
    bidId      : UUID,
    interested : Boolean
  ) returns {
    success  : Boolean;
    message  : String(300);
    feedback : String(30);
  };

  action getLeaderReviewResume(
    bidId : UUID
  ) returns {
    fileName      : String(255);
    mediaType     : String(100);
    contentBase64 : LargeString;
    url           : String(1000);
  };
}
