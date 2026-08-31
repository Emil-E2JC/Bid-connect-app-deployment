namespace htr.e0006.bidconnect.candidate;

using { htr.e0006.bidconnect.service.BidConnectDataService as db } from './external/BidConnectExternalService';

// @requires: ['Candidate', 'Admin']
service CandidateService @(path: '/odata/v4/candidate') {

  @readonly
  entity Headquarters as projection on db.Headquarters { key code, description as name };
  
  @readonly
  entity BidderInstructions as projection on db.PicklistValues { key ID, code, description, richText, isActive } where tableName = 'BIDDER_INSTRUCTIONS' and isActive = true;

  @readonly
  entity Unions as projection on db.Unions;
  
  @readonly
  entity Postings as projection on db.Postings {
    key ID,
        postingId,
        status,
        requisition,
        requisitionLinks,
        beginDate,
        endDate,
        postingOpenDateTime,
        postingCloseDateTime,
        statusDate,
        jobCode,
        laborAgreementDept,
        postingDescription,
        qualificationsSummary,
        priorityScenario,
        priorityProcessedAt,
        createdAt,
        createdBy,
        modifiedAt,
        modifiedBy,
        isDeleted,
        deletedAt,
        deletedBy,
        virtual submitBidTitle           : String(200),
        virtual currentUserBidStatus     : String(30),
        virtual currentUserBidId         : UUID,
        virtual currentUserBidDisposition: String(30),
        virtual bidCodeNotes             : String(60)
  };

  annotate Postings with {
    submitBidTitle           @Capabilities.SortRestrictions.NonSortableProperties;
    currentUserBidStatus     @Capabilities.SortRestrictions.NonSortableProperties;
    currentUserBidId         @Capabilities.SortRestrictions.NonSortableProperties;
    currentUserBidDisposition @Capabilities.SortRestrictions.NonSortableProperties;
    bidCodeNotes             @Capabilities.SortRestrictions.NonSortableProperties;
  };

  @readonly entity RequisitionStatuses as projection on db.RequisitionStatuses;
  @readonly entity RequisitionStatusReasons as projection on db.RequisitionStatusReasons;
  @readonly entity AwardDispositions as projection on db.AwardDispositions;
  @readonly entity HowFilledOptions as projection on db.HowFilledOptions;

  @readonly
  entity Requisitions as projection on db.Requisitions;

  @readonly
  entity Positions as projection on db.Positions;

  @readonly
  entity JobCodes as projection on db.JobCodes;

  entity ResumeAttachments as projection on db.ResumeAttachments;

  annotate ResumeAttachments with {
    content   @Core.MediaType: mediaType;
    mediaType @Core.IsMediaType;
  };

  // @restrict: [
  //   { grant: ['READ', 'CREATE', 'UPDATE'], to: 'Candidate', where: 'employee.workEmail = $user' },
  //   { grant: ['*'], to: 'Admin' }
  // ]
  entity Bids as projection on db.BidSubmissions {
    key ID,
    bidEventId,
    posting,
    position,
    employee,
    submissionDateTime,
    disposition,
    aRights,
    bidPriority,
    priorityAssignedAt,
    priorityScenario,
    priorityStatus,
    bidSequence,
    resumeFileName,
    resume,
    position.location.description as postingLocationDescription,
    virtual totalBidsForPosting  : Integer,
    virtual requisitionStatus    : String(20)
  };

  annotate Bids with {
    requisitionStatus @Capabilities.SortRestrictions.NonSortableProperties;
    requisitionStatus @Capabilities.FilterRestrictions.NonFilterableProperties;
  };

  function canSubmitBid(postingId : UUID) returns {
    canSubmit : Boolean;
    reason    : String;
  };

  action submitBid(
    postingId       : UUID,
    resumeFileName  : String,
    resumeFileSize  : Integer,
    resumeMediaType : String,
    aRightsClaimed  : Boolean
  ) returns {
    success            : Boolean;
    message            : String;
    bidId              : UUID;
    resumeAttachmentId : UUID;
  };

  action withdrawBid(bidId : UUID) returns {
    success : Boolean;
    message : String;
  };
}
