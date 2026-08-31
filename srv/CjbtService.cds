namespace htr.e0006.bidconnect.cjbt;

using { htr.e0006.bidconnect.service.BidConnectDataService as db } from './external/BidConnectExternalService';


type AvailableBidActionOption {
  actionId          : Integer;
  actionType        : Integer;
  actionDescription : String(40);
  reasonId          : Integer;
  reasonCode        : String(10);
  reasonDescription : String(100);
  displayOrder       : Integer;
  actionDisplayOrder : Integer;
  reasonDisplayOrder : Integer;
  commentRequired    : Boolean;
  awardDispositionStatus : Integer;
  awardDispositionDescription : String(80);
}


type AvailableAwardRequisitionOption {
  requisitionKey       : UUID;
  requisitionId        : String(30);
  positionId           : String(40);
  positionTitle        : String(160);
  positionStatus       : String(30);
  payScaleLevel        : String(40);
  payRate              : Decimal(10,2);
  displayText          : String(300);
  isCurrentAllocation  : Boolean;
  isAutoSelected       : Boolean;
}

type AvailableAwardHeadquarterOption {
  code        : String(120);
  description : String(255);
  source      : String(30);
  displayText : String(400);
}

type EmailPreviewRequest {
  bidId   : String;
  action  : String;  // OFFER, REJECTION, TRANSFER, FOLLOWUP
  reason  : String;  // Optional: specific reason for action
}

type EmailPreviewResponse {
  emailConfigured    : Boolean;
  bidId              : String;
  templateId         : String;
  templateName       : String;
  communicationMode  : String(20);
  renderedSubject    : String;
  renderedBodyHtml   : LargeString;
  renderedTo         : String;
  renderedCc         : String;
  renderedBcc        : String;
  variables          : LargeString;
  originalTemplate   : {
    subject     : String;
    bodyHtml    : LargeString;
    toRecipients: String;
  };
}

type EmailCustomRequest {
  bidId              : String;
  templateId         : String;
  actionType         : Integer;
  actionReasonId     : Integer;
  variables          : LargeString;
  renderedSubject    : String;
  renderedBodyHtml   : LargeString;
  renderedTo         : String;
  renderedCc         : String;
  renderedBcc        : String;
}

type EmailCustomResponse {
  success   : Boolean;
  messageId : String;
  message   : String;
  bidId     : String;
}


// @requires: ['CJBT', 'Admin']
service CjbtService @(path: '/odata/v4/cjbt') {

  @readonly
  entity Requisitions as projection on db.Requisitions {
    *,
    // Runtime-derived values used by the Requisition Search list and detail page.
    virtual hiringLeaderName        : String(160),
    virtual activePostingsCount @(UI.Hidden) : Integer default 0,
    virtual activePosting             : String(30) default '',
    virtual bidsReceivedCount         : Integer default 0,
    virtual requisitionPageTitle                 : String(200),
    virtual requisitionHeaderStatus              : String(200),
    virtual requisitionStatusDescription         : String(80),
    virtual requisitionStatusReasonDescription   : String(120),
    virtual awardDispositionDescription          : String(80),
    virtual awardDispositionSelectable           : String(1),
    virtual allBiddersFinal                       : Boolean default false,
    virtual howFilledDescription                 : String(120),
    virtual postingId @(UI.Hidden)                : String(30)
  } actions {
    action saveRequisition(
      reasonForVacancy      : String(120),
      postingDescription    : String(200),
      desiredQualifications : String(200),
      flexibleLocationsCsv  : String(200),
      workSchedule          : String(200),
      bidCode               : String(40)
    ) returns {
      success : Boolean;
      message : String;
    };

    action updateRequisitionBidCode(
      bidCode                     : String(40),
      requisitionStatusCode       : Integer,
      requisitionStatusReasonCode : String(10),
      awardDispositionStatus      : Integer,
      contractSection             : String(80),
      howFilled                   : Integer,
      otherAgreement              : String(255)
    ) returns {
      success : Boolean;
      message : String;
    };

    action getEligibleBidCodes() returns {
      suggestedBidCode : String(40);
      candidateCount   : Integer;
      returnedCount    : Integer;
      matchLevel       : String(20);
      message          : String(500);
      candidatesJson   : LargeString;
    };

    action sendToApproval(
      reasonForVacancy      : String(120),
      postingDescription    : String(200),
      desiredQualifications : String(200),
      flexibleLocationsCsv  : String(200),
      workSchedule          : String(200),
      bidCode               : String(40)
    ) returns {
      success : Boolean;
      message : String;
    };

    // Business cancellation retains the requisition and sets both statuses to Cancelled.
    action cancelRequisition() returns {
      success : Boolean;
      message : String;
    };
  };

  annotate Requisitions with {
    submittedAt @Common.Label : 'Submitted At';
  };

  @readonly
  entity ApplicantActions as projection on db.ApplicantActions;
  @readonly entity RequisitionStatuses as projection on db.RequisitionStatuses;
  @readonly entity RequisitionStatusReasons as projection on db.RequisitionStatusReasons;
  @readonly entity AwardDispositions as projection on db.AwardDispositions;

  // Fixed picklist entities for filter bar dropdowns
  @readonly entity RequisitionStatusPicklist {
    key code : String(30);
  };
  @readonly entity ApprovalStatusPicklist {
    key code : String(20);
  };
  @readonly entity NextAvailableAwardDispositions as projection on db.NextAvailableAwardDispositions;
  @readonly entity HowFilledOptions as projection on db.HowFilledOptions;
  @readonly entity ContractSections as projection on db.ContractSections;
  @readonly entity AwardEvents as projection on db.PicklistValues { key ID, code, description, parentCode } where tableName = 'AWARD_EVENT' and isActive = true;
  @readonly entity AwardEventReasons as projection on db.PicklistValues { key ID, code, description, parentCode } where tableName = 'AWARD_EVENT_REASON' and isActive = true;
  @readonly
  entity ApplicantActionReasons as projection on db.ApplicantActionReasons;
  @readonly
  entity NextAvailableActions as projection on db.NextAvailableActions;
  @readonly
  entity BidActions as projection on db.BidActions;
  @readonly
  entity BidSubmissions as projection on db.BidSubmissions actions {
    action submitAction(
      actionId          : Integer,
      reasonId          : Integer,
      notes             : String,
      overridePriority  : String(3),
      awardStatus       : String(30),
      awardDispositionStatus : Integer,
      awardReportDate   : Date,
      awardNotes        : String(200),
      contractSection   : String(80),
      otherAgreement    : String(255),
      howFilled         : String(80),
      event             : String(80),
      eventReason       : String(120),
      payScaleLevel     : String(40),
      payRate           : Decimal(10,2),
      headquarterCode   : String(120),
      offerEmailType    : String(20),
      offerEmailTo      : String(160),
      awardRequisitionId: UUID
    ) returns BidSubmissions;

    action saveAwardOffer(
      awardStatus       : String(30),
      awardDispositionStatus : Integer,
      awardReportDate   : Date,
      awardNotes        : String(200),
      contractSection   : String(80),
      otherAgreement    : String(255),
      howFilled         : String(80),
      event             : String(80),
      eventReason       : String(120),
      payScaleLevel     : String(40),
      payRate           : Decimal(10,2),
      headquarterCode   : String(120),
      offerEmailType    : String(20),
      offerEmailTo      : String(160),
      awardRequisitionId: UUID
    ) returns BidSubmissions;
  };

  annotate BidSubmissions with {
    submissionDateTime @Common.Label : 'Submission Date';
  };

  @readonly
  @cds.redirection.target
  entity Locations as projection on db.Locations;
  @readonly
  entity BidCodes as projection on db.BidCodes;
  @readonly
  entity BidUnits as projection on db.BidUnits;
  @readonly
  @cds.redirection.target: false
  entity Headquarters as projection on db.Headquarters { key code, description as name };
  @readonly
  entity JobCodes as projection on db.JobCodes;
  @readonly
  entity Positions as projection on db.Positions;
  @readonly
  entity Unions as projection on db.Unions;
  @readonly
  entity Employees as projection on db.Employees;
  @readonly
  entity EmployeeSnapshots as projection on db.EmployeeSnapshots;
  @readonly
  entity PostingPositionSnapshots as projection on db.PostingPositionSnapshots;
  @readonly
  entity VacancyReasons as projection on db.VacancyReasons;
  @readonly
  entity Postings as projection on db.Postings;
  @readonly
  entity AwardOffers as projection on db.AwardOffers;
  @readonly
  entity AwardRequisitionAllocations as projection on db.AwardRequisitionAllocations;
  @readonly
  entity RequisitionPositions as projection on db.RequisitionPositions;
  @readonly
  entity PostingRequisitions as projection on db.PostingRequisitions;

  // Editable only through the Requisition bound actions; exposed for loading selections.
  @readonly
  entity RequisitionFlexibleLocations as projection on db.RequisitionFlexibleLocations;

  @readonly
  entity EmailTemplates as projection on db.EmailTemplates;
  @readonly
  entity EmailTemplateVariables as projection on db.EmailTemplateVariables;
  @readonly
  entity EmailLogs as projection on db.EmailLogs;
  @readonly
  entity UnionRules as projection on db.UnionRules;

  action validatePostingSelection(
    requisitionId     : UUID,
    requisitionIdsCsv : String(2000)
  ) returns {
    success : Boolean;
    message : String;
  };

  action createPosting(
    requisitionId          : UUID,
    requisitionIdsCsv      : String(2000),
    postingStartDate       : Date,
    postingEndDate         : Date,
    postingDescription     : String(200),
    qualificationsSummary  : String(200)
  ) returns {
    success  : Boolean;
    message  : String;
    postingID: UUID;
  };

  action updatePosting(
    postingID              : UUID,
    postingStartDate       : Date,
    postingEndDate         : Date,
    postingDescription     : String(200),
    qualificationsSummary  : String(200)
  ) returns {
    success  : Boolean;
    message  : String;
    postingID: UUID;
  };


  action cancelPosting(
    postingID : UUID
  ) returns {
    success  : Boolean;
    message  : String;
    postingID: UUID;
  };

  action getAvailableBidActionOptions(bidId : UUID) returns many AvailableBidActionOption;
  action getAvailableAwardRequisitions(bidId : UUID) returns many AvailableAwardRequisitionOption;
  action getAvailableAwardHeadquarters(bidId : UUID, requisitionId : UUID) returns many AvailableAwardHeadquarterOption;
/**
   * GET EMAIL PREVIEW
   * Returns template with variables filled
   */
  action getEmailPreview(request: EmailPreviewRequest) 
    returns EmailPreviewResponse;

  /**
   * SEND EMAIL CUSTOM
   * Sends email with custom content (user edits)
   */
  action sendEmailCustom(request: EmailCustomRequest) 
    returns EmailCustomResponse;

  action downloadResume(bidId : UUID) returns {
    fileName      : String;
    mediaType     : String;
    contentBase64 : LargeString;
  };

  // ─── TEST ONLY: delete before production ───────────────────────────────────
  action _testCpiPositionUpdate(bidId : UUID) returns String;
  action _testCpiRequisition(bidId : UUID) returns String;
  action _testAssessmentEligibility() returns String;
  action _testAssessmentMetadata() returns String;
  action _testPositiveDiscipline(lanIds : String, postingDate : String) returns String;
  action _testResolveCpiDestination() returns String;

  // Returns a fault-tolerant, flattened Bidder Details payload. Optional
  // assessment/PD/action-history sources are allowed to be empty without
  // invalidating the primary Bid and Employee information.
  function getBidExtraInfo(bidId : UUID) returns {
    bidder : {
      bidEventId               : String(30);
      legalLastName            : String(80);
      legalFirstName           : String(80);
      employeeId               : String(20);
      lanId                    : String(40);
      workEmail                : String(160);
      personalEmail            : String(160);
      employmentType           : String(40);
      headquarterDescription   : String(160);
      locationDescription      : String(160);
      unionDescription         : String(160);
      department               : String(120);
      division                 : String(80);
      costCenter               : String(40);
      currentPositionTitle     : String(160);
      currentPositionId        : String(40);
      currentJobDescription    : String(160);
      currentWorkSchedule      : String(120);
      managerName              : String(160);
      payScaleGroup            : String(40);
      payScaleLevel            : String(40);
      careerStage              : String(80);
      tieBreakCode             : String(40);
      hireDate                 : String;
      adjustedServiceDate      : String;
      bidARights               : Boolean;
      topOfRateIndicator       : Boolean;
      probationStatus          : Boolean;
      currentActionDescription : String(80);
      currentReasonDescription : String(120);
      currentNotes             : String(256);
      currentBidDisposition    : String(30);
      personnelArea             : String(20);
      personnelSubArea          : String(20);
    };
    assessments : many {
      assessmentType : String;
      status         : String;
      assessmentDate : String;
      assessor       : String;
      remarks        : String;
    };
    eligibility : {
      disciplinaryRestriction : String;
      restrictionDate         : String;
      recallLayoffStatus      : String;
      requiredCertifications  : String;
      licenseExpiration       : String;
      medicalFitnessClearance : String;
      rehireEligibility        : String;
      priorityRanking           : String(3);
      priorityScenario          : String(20);
      priorityStatus            : String(30);
      priorityAssignedAt        : String;
      priorityRuleDescription   : String(500);
    };
    activePD : many {
      pdCode      : String;
      description : String;
      startDate   : String;
      endDate     : String;
      status      : String;
    };
    actionHistory : many {
      effectiveDate     : String;
      actionDescription : String(80);
      reasonDescription : String(120);
      disposition       : String(40);
      notes             : String(256);
      userId            : String(255);
    };
    awardOffer : {
      ![exists]              : Boolean;
      awardId                : String(30);
      status                 : String(30);
      awardDispositionStatus : Integer;
      awardDispositionDescription : String(80);
      bidStatus              : String(30);
      employeeId             : String(20);
      positionId             : String(40);
      positionTitle          : String(160);
      positionStatus         : String(30);
      requisitionKey         : UUID;
      requisitionId          : String(30);
      requisitionDisplay     : String(300);
      allocationStatus      : String(20);
      allocatedAt           : String;
      allocatedBy           : String(255);
      bidAction              : String(80);
      bidReason              : String(120);
      reportDate             : String;
      notes                  : String(200);
      contractSection        : String(80);
      contractSectionDescription : String(120);
      otherAgreement         : String(255);
      howFilled              : String(80);
      howFilledDescription   : String(120);
      event                  : String(80);
      eventReason            : String(120);
      payScaleLevel          : String(40);
      payRate                : Decimal(10,2);
      headquarterCode   : String(120);
      headquarterDescription : String(160);
      offerEmailType         : String(20);
      offerEmailTo           : String(160);
      changedAt              : String;
      changedBy              : String(255);
    };
  };
}

annotate CjbtService.Requisitions with {
  requisitionId     @Common.Label : 'Requisition ID';
  primaryPosition   @Common.Label : 'Position ID';
  status            @Common.Label : 'Status';
  approvalStatus    @Common.Label : 'Approval Status';
  jobCode           @Common.Label : 'Job Title';
  hiringLeader      @Common.Label : 'Hiring Leader';
  hiringLeaderName  @Common.Label : 'Hiring Leader';
  bidCode             @Common.Label : 'Bid Code';
  activePostingsCount @Common.Label : 'Number of Active Postings' @UI.Hidden : true;
  activePosting       @Common.Label : 'Active Posting';
  postingId           @Common.Label : 'Active Posting' @UI.Hidden : true;
  bidsReceivedCount   @Common.Label : 'No. of Active Bids';
  submittedAt       @Common.Label : 'Submitted At';
}
