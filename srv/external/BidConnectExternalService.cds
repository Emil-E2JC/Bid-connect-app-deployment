namespace htr.e0006.bidconnect.service;

// --- ENUMERATED TYPES ---
type RequisitionStatus : String(30) enum { Draft; Submitted; MoreInfoRequested; Approved; Rejected; Open; Closed; Hold; ReleasedURA; Cancelled; }
type PostingStatus     : String(20) enum { Pending; Active; Closed; Cancelled; }
type BidDisposition    : String(30) enum { Submitted; Withdrawn; InProcess; Awarded; Bypassed; Declined; NotSelected; Hold; }
type AwardStatus       : String(30) enum { Pending; Offered; Accepted; AwardFilled; Declined; Rescinded; Completed; Cancelled; }
type AwardAllocationStatus : String(20) enum { Active; Released; }
type EmailStatus       : String(20) enum { Queued; Sent; Failed; }
type ApprovalStatus    : String(20) enum { Pending; Approved; Rejected; Draft; Cancelled; }
type PriorityScenario   : String(20) enum { IBEW; ESC; TRANSFER; }
type PriorityRunStatus  : String(30) enum { Queued; Running; Completed; CompletedWithErrors; Failed; Skipped; }
type PriorityEvalStatus : String(20) enum { Pending; Matched; NoMatch; Error; Skipped; }
type PrioritySource     : String(30) enum { FIXED; LOP_OVERRIDE; HQ_BID_RIGHTS; }
type PriorityCode       : String(3);
type RuleComparisonOperator : String(20) enum { EQUALS; NOT_EQUALS; BEGINS_WITH; CONTAINS; }

@cds.external: true
service BidConnectDataService {

  @cds.persistence.skip: true
  entity Locations {
    key code          : String(120);
        name          : String(255);
        description   : String(255);
        startDate     : Date;
        endDate       : Date;
        status        : String(40);
        division      : String(120);
        workArea      : String(120);
        address1      : String(255);
        address2      : String(255);
        city          : String(100);
        state         : String(100);
        postalCode    : String(20);
        country       : String(100);
  }

  @cds.persistence.skip: true
  entity Headquarters {
    key code          : String(120);
        name          : String(255);
        description   : String(255);
        startDate     : Date;
        endDate       : Date;
        status        : String(40);
        division      : String(120);
        workArea      : String(120);
        address1      : String(255);
        address2      : String(255);
        city          : String(100);
        state         : String(100);
        postalCode    : String(20);
        country       : String(100);
  }

  @cds.persistence.skip: true
  entity BidUnits {
    key code        : String(40);
        description : String(255);
  }

  // @cds.persistence.skip: true
  // entity VacancyReasons {
  //   key code        : String(80);
  //       description : String(255);
  // }

  @cds.persistence.skip: true
  entity JobCodes {
    key code        : String(40);
        description : String(160);
  }

  @cds.persistence.skip: true
  entity JobLevels {
    key code        : String(10);
        description : String(255);
        optionID    : String(20);
  }


  @cds.persistence.skip: true
  entity BidCodes {
    key ID             : Integer;
        BidCodeId      : Integer;
        StartDt        : Date;
        EndDt          : Date;
        ShortDesc      : String(16);
        LongDesc       : String(40);
        JobId          : Integer;
        BidGrpCd       : String(2);
        HdqtrsCd       : Integer;
        ContractDeptId : Integer;
        FullPartTimeCd : String(2);
        WorkSchedGrpJB : String(8);
        ShiftCd        : String(1);
        JobVacMsg      : String(60);
        LstUpdOprID    : String(13);
        LstUpdDt       : Timestamp;
  }

  @cds.persistence.skip: true entity ApplicantActions { key ID: Integer; ActionType: Integer; ActionDesc: String(40); LstUpdOprID: String(20); LstUpdDt: Timestamp; }
  @cds.persistence.skip: true entity ApplicantActionReasons { key ID: Integer; ActionType: Integer; ActionRsn: String(10); ActionRsnDesc: String(100); DisplayOrder: Integer; AwardDispStat: Integer; LstUpdOprID: String(20); LstUpdDt: Timestamp; CommentRequired: String(1); EmailEnabled: Boolean default false; EmailType: String(20); EmailMode: String(20) default 'REVIEW'; IsFinal: Boolean default false; action: Association to ApplicantActions on action.ActionType = $self.ActionType; }
  @cds.persistence.skip: true entity NextAvailableActions { key ID: Integer; ActionType: String(10); ActionRsn: String(10); DisplayOrder: Integer; ActionType_Next: Integer; ActionRsn_Next: String(10); LstUpdOprID: String(20); LstUpdDt: Timestamp; }
  @cds.persistence.skip: true entity RequisitionStatuses { key ReqStat: Integer; ReqStatDesc: String(80); }
  @cds.persistence.skip: true entity RequisitionStatusReasons { key ReqStat: Integer; key ReqStatReas: String(10); ReqStatReasDesc: String(120); }
  @cds.persistence.skip: true entity AwardDispositions { key ID: Integer; AwardDispStat: Integer; AwardDispStatDesc: String(80); ReqStat: Integer; ReqStatReas: String(10); DeriveStartDtInd: String(1); SetURADtInd: String(1); HowFilledCd: String(10); Selectable: String(1); LstUpdOprId: String(20); }
  @cds.persistence.skip: true entity NextAvailableAwardDispositions { key ID: Integer; CurrentStatus: Integer; NextStatus: Integer; Selectable: String(1); LstUpdOprId: String(20); }
  @cds.persistence.skip: true entity HowFilledOptions { key ID: Integer; HowFilledCd: Integer; HowFilledDesc: String(120); LstUpdOprId: String(20); }
  @cds.persistence.skip: true entity ContractSections { key ID: Integer; PrsnlSubArea: Integer; ContractSectionCd: String(40); ObsoleteCd: String(1); HowFilledCd: Integer; LstUpdOprId: String(20); }

  @cds.persistence.skip: true
  entity Employees {
    key employeeId                  : String(20);
        lanId                       : String(40);
        legalFirstName              : String(80);
        legalLastName               : String(80);
        preferredName               : String(80);
        workEmail                   : String(160);
        personalEmail               : String(160);
        employeeStatus              : String(40);
        employeeEventReason         : String(80);
        employmentType              : String(40);
        employeeClass               : String(40);
        company                     : String(80);
        businessUnit                : String(80);
        division                    : String(80);
        department                  : String(120);
        location                    : Association to Locations;
        headquarter                 : Association to Headquarters;
        costCenter                  : String(40);
        supervisor                  : Association to Employees;
        currentPosition             : Association to Positions;
        currentJobCode              : Association to JobCodes;
        laborAgreementDept          : String(80);
        personnelArea               : String(20);
        personnelSubArea            : String(20);
        promoDemoArea               : String(80);
        payScaleArea                : String(20);
        payScaleType                : String(20);
        payScaleGroup               : String(40);
        payScaleLevel               : String(40);
        currentShift                : String(40);
        currentWorkSchedule         : String(120);
        standardWeeklyHours         : Decimal(5,2);
        hireDate                    : Date;
        originalHireDate            : Date;
        adjustedServiceDate         : Date;
        escGoldCircle               : Boolean default false;
        careerStage                 : String(80);
        probationStatus             : Boolean default false;
        disciplinaryRestrictionFlag : Boolean default false;
        disciplinaryRestrictionDate : Date;
        recallLayoffStatus          : String(80);
        rehireEligibility           : String(80);
        qualificationProfileId      : String(80);
        requiredCertificationFlags  : String(500);
        licenseExpirationDates      : String(500);
        medicalFitnessClearanceFlag : Boolean;
        previousBidAwardDate        : Date;
        topOfRateIndicator          : Boolean;
        topOfRateDate               : Date;
        tieBreakCode                : String(40);
        union                       : Association to Unions;
        bidUnit                     : Association to BidUnits;
        aRights                     : Boolean;
        createdAt                   : Timestamp;
        createdBy                   : String(255);
        modifiedAt                  : Timestamp;
        modifiedBy                  : String(255);
        isDeleted                   : Boolean default false;
        deletedAt                   : Date;
        deletedBy                   : String;
  }

  @cds.persistence.skip: true
  entity Positions {
    key positionId                  : String(40);
        positionTitle               : String(160);
        postingDescription          : String(200);
        desiredQualifications       : String(200);
        status                      : String(40);
        effectiveStartDate          : Date;
        targetFillDate              : Date;
        jobCode                     : Association to JobCodes;
        jobLevel                    : Association to JobLevels;
        gasPoolDrugTest             : Boolean;
        frClothing                  : Boolean;
        fieldFacing                 : Boolean;
        transmissionLine            : Boolean;
        classALicense               : Boolean;
        jobFamily                   : String(120);
        jobSubFamily                : String(120);
        payScaleArea                : String(20);
        payScaleType                : String(20);
        payScaleGroup               : String(40);
        payScaleLevel               : String(40);
        hourlyRateMin               : Decimal(10,2);
        hourlyRateMax               : Decimal(10,2);
        company                     : String(80);
        businessUnit                : String(80);
        division                     : String(80);
        department                  : String(120);
        location                    : Association to Locations;
        headquarter                 : Association to Headquarters;
        promoDemoArea               : String(80);
        nerc                        : Boolean;
        faa                         : Boolean;
        employmentType              : String(40);
        employeeClass               : String(40);
        region                      : String(80);
        costCenter                  : String(40);
        manager                     : Association to Employees;
        union                       : Association to Unions;
        workSchedule                : String(120);
        regularTemporary            : String(40);
        fullTimePartTime            : String(40);
        incumbent                   : Association to Employees;
        careerStage                 : String(80);
        createdAt                   : Timestamp;
        createdBy                   : String(255);
        modifiedAt                  : Timestamp;
        modifiedBy                  : String(255);
        isDeleted                   : Boolean default false;
        deletedAt                   : Date;
        deletedBy                   : String;
  }

  @cds.persistence.skip: true
  entity Requisitions {
    key ID                      : UUID;
        requisitionId           : String(30);
        status                  : RequisitionStatus default 'Draft';
        approvalStatus          : ApprovalStatus default 'Draft';
        reason                  : String(80);
        reasonForVacancy        : Association to VacancyReasons;
        jobCode                 : Association to JobCodes;
        jobLevel                : Association to JobLevels;
        hiringLeader            : Association to Employees;
        laborAgreementDept      : String(80);
        classALicense           : Boolean;
        gasPoolDrugTest         : Boolean;
        promoDemoArea           : String(80);
        postingDescription      : String(200);
        desiredQualifications   : String(200);
        requirements            : String(200);
        workSchedule            : String(200);
        bidCode                 : String(40);
        requisitionStatusCode       : Integer;
        requisitionStatusReasonCode : String(10);
        awardDispositionStatus      : Integer;
        contractSection             : String(80);
        howFilled                   : Integer;
        otherAgreement              : String(255);
        requisitionStatusMaster : Association to RequisitionStatuses
          on requisitionStatusMaster.ReqStat = $self.requisitionStatusCode;
        requisitionStatusReason : Association to RequisitionStatusReasons
          on requisitionStatusReason.ReqStat = $self.requisitionStatusCode
         and requisitionStatusReason.ReqStatReas = $self.requisitionStatusReasonCode;
        awardDisposition : Association to AwardDispositions
          on awardDisposition.AwardDispStat = $self.awardDispositionStatus;
        howFilledOption : Association to HowFilledOptions
          on howFilledOption.HowFilledCd = $self.howFilled;
        pointOfAssembly         : String(120);
        overDriverVehicleRatio  : String(10);
        staffingConsultant      : Association to Employees;
        approvedBy              : Association to Employees;
        submittedAt             : Timestamp;
        approvedAt              : Timestamp;
        rejectedAt              : Timestamp;
        approvalComments        : String(200);
        primaryPosition         : Association to Positions;
        Positions               : Composition of  RequisitionPositions on Positions.requisition = $self;
        flexibleLocations       : Composition of many RequisitionFlexibleLocations on flexibleLocations.requisition = $self;
        postingLinks            : Composition of many PostingRequisitions on postingLinks.requisition = $self;
        createdAt               : Timestamp;
        createdBy               : String(255);
        modifiedAt              : Timestamp;
        modifiedBy              : String(255);
        isDeleted               : Boolean default false;
        deletedAt               : Date;
        deletedBy               : String;
        
        
  }

  @cds.persistence.skip: true
  entity Postings {
    key ID                      : UUID;
        postingId               : String(30);
        status                  : PostingStatus default 'Pending';
        requisition             : Association to Requisitions;
        requisitionLinks        : Composition of many PostingRequisitions on requisitionLinks.posting = $self;
        beginDate               : Date;
        endDate                 : Date;
        postingOpenDateTime     : Timestamp;
        postingCloseDateTime    : Timestamp;
        statusDate              : Timestamp;
        jobCode                 : Association to JobCodes;
        laborAgreementDept      : String(80);
        postingDescription      : String(200);
        qualificationsSummary   : String(200);
        priorityScenario        : PriorityScenario;
        priorityProcessedAt     : Timestamp;
        bids                     : Composition of many BidSubmissions on bids.posting = $self;
        createdAt               : Timestamp;
        createdBy               : String(255);
        modifiedAt              : Timestamp;
        modifiedBy              : String(255);
        isDeleted               : Boolean default false;
        deletedAt               : Date;
        deletedBy               : String;
  }

  @cds.persistence.skip: true
  entity BidSubmissions {
    key ID                      : UUID;
        bidEventId              : String(30);
        posting                 : Association to Postings not null;
        position                : Association to Positions;
        employee                : Association to Employees;
        submissionDateTime      : Timestamp;
        submissionProxy         : String(80);
        disposition             : BidDisposition default 'Submitted';
        aRights                 : Boolean;
        bidPriority             : PriorityCode;
        priorityAssignedAt      : Timestamp;
        priorityRun             : Association to BidPriorityRuns;
        priorityRule            : Association to BidPriorityRules;
        priorityScenario        : PriorityScenario;
        priorityStatus          : PriorityEvalStatus default 'Pending';
        bidSequence             : Integer;
        tieBreakCode            : String(40);
        resumeFileName          : String(255);
        lastAction              : Association to ApplicantActions;
        lastActionReason        : Association to ApplicantActionReasons;
        lastActionDate          : Timestamp;
        dmlExp                  : Date;
        wrExp1                  : Date;
        wrExp2                  : Date;
        resume                  : Composition of one ResumeAttachments on resume.bid = $self;
        actions                 : Composition of many BidActions on actions.bid = $self;
        award                   : Composition of one AwardOffers on award.bid = $self;
        awardAllocations        : Composition of many AwardRequisitionAllocations on awardAllocations.bid = $self;
        createdAt               : Timestamp;
        createdBy               : String(255);
        modifiedAt              : Timestamp;
        modifiedBy              : String(255);
        isDeleted               : Boolean default false;
        deletedAt               : Date;
        deletedBy               : String;
        flagLeaderReview: Boolean;
  }

  @cds.persistence.skip: true
  entity BidAssessments {
    key ID                      : UUID;
        bid                     : Association to BidSubmissions not null;
        assessmentType          : String(120);
        status                  : String(40);
        assessmentDate          : Date;
        assessor                : String(120);
        remarks                 : String(300);
        isDeleted               : Boolean default false;
        deletedAt               : Date;
        deletedBy               : String;
  }

  @cds.persistence.skip: true
  entity EmployeeActivePD {
    key ID                      : UUID;
        employee                : Association to Employees not null;
        pdCode                  : String(40);
        description             : String(200);
        startDate               : Date;
        endDate                 : Date;
        status                  : String(40);
        recordTracking          : String(40);
        category                : String(120);
        level                   : String(120);
        subcategory             : String(500);
        functionalArea          : String(120);
        createdByLanId          : String(40);
        isDeleted               : Boolean default false;
        deletedAt               : Date;
        deletedBy               : String;
  }

  @cds.persistence.skip: true
  entity AwardOffers {
    key ID                      : UUID;
        awardId                 : String(30);
        bid                     : Association to BidSubmissions;
        employee                : Association to Employees;
        position                : Association to Positions;
        requisition             : Association to Requisitions;
        status                  : AwardStatus default 'Pending';
        awardDispositionStatus  : Integer;
        bidAction               : String(80);
        bidReason               : String(120);
        reportDate              : Date;
        notes                   : String(200);
        contractSection         : String(80);
        otherAgreement          : String(255);
        howFilled               : String(80);
        event                   : String(80);
        eventReason             : String(120);
        payScaleLevel           : String(40);
        payRate                 : Decimal(10,2);
        headquarter             : Association to Headquarters;
        offerEmailType          : String(20);
        offerEmailTo            : String(160);
        changeDateTime          : Timestamp;
        changedBy               : String(255);
        allocationStatus        : AwardAllocationStatus;
        allocatedAt             : Timestamp;
        allocatedBy             : String(255);
        allocationReleasedAt    : Timestamp;
        allocationReleasedBy    : String(255);
        allocationReleaseReason : String(200);
        ecTriggerStatus          : String(20);
        ecTriggeredAt            : Timestamp;
        ecTriggerMessage         : String(1000);
        ecCorrelationId          : String(120);
        allocations             : Composition of many AwardRequisitionAllocations on allocations.award = $self;
        createdAt               : Timestamp;
        createdBy               : String(255);
        modifiedAt              : Timestamp;
        modifiedBy              : String(255);
        isDeleted               : Boolean default false;
        deletedAt               : Date;
        deletedBy               : String;
  }


  @cds.persistence.skip: true
  entity AwardRequisitionAllocations {
    key ID                      : UUID;
        award                   : Association to AwardOffers not null;
        bid                     : Association to BidSubmissions not null;
        posting                 : Association to Postings not null;
        requisition             : Association to Requisitions not null;
        position                : Association to Positions not null;
        status                  : AwardAllocationStatus default 'Active';
        allocationLockKey       : String(80);
        allocatedAt             : Timestamp;
        allocatedBy             : String(255);
        requisitionStatusBefore : String(30);
        releasedAt              : Timestamp;
        releasedBy              : String(255);
        releaseReason           : String(200);
        createdAt               : Timestamp;
        createdBy               : String(255);
        modifiedAt              : Timestamp;
        modifiedBy              : String(255);
        isDeleted               : Boolean default false;
        deletedAt               : Date;
        deletedBy               : String;
  }

  @cds.persistence.skip: true
  entity RequisitionPositions {
    key ID                      : UUID;
        requisition             : Association to Requisitions;
        position                : Association to Positions;
  }

  @cds.persistence.skip: true
  entity PostingRequisitions {
    key ID                      : UUID;
        posting                 : Association to Postings not null;
        requisition             : Association to Requisitions not null;
        isPrimary               : Boolean default false;
        createdAt               : Timestamp;
        createdBy               : String(255);
        modifiedAt              : Timestamp;
        modifiedBy              : String(255);
        isDeleted               : Boolean default false;
        deletedAt               : Date;
        deletedBy               : String;
  }

  @cds.persistence.skip: true
  entity RequisitionFlexibleLocations {
    key ID                      : UUID;
        requisition             : Association to Requisitions;
        location                : Association to Headquarters;
  }

  @cds.persistence.skip: true
  entity ResumeAttachments {
    key ID                      : UUID;
        bid                     : Association to BidSubmissions;
        fileName                : String(255);
        mediaType               : String(100);
        size                    : Integer;
        content                 : LargeBinary;
        storagePath             : String(500);
  }



  @cds.persistence.skip: true
  entity BidActions {
    key ID                      : UUID;
        // validFrom               : Timestamp;
        // validTo                 : Timestamp;
        bid                     : Association to BidSubmissions;
        // employee                : Association to Employees;
        // requisition             : Association to Requisitions;
        // position                : Association to Positions;
        effectiveDate           : Date;
        action                  : Association to ApplicantActions;
        reason                  : Association to ApplicantActionReasons;
        disposition             : BidDisposition;
        notes                   : String(256);
        actedBy                 : String(255);
        documentFileName        : String(255);
        changeDateTime          : Timestamp;
  }

  @cds.persistence.skip: true
  entity JobLOPs {
    key ID                      : UUID;
        beginDate               : Date;
        endDate                 : Date;
        jobCode                 : Association to JobCodes;
        direction               : String(40);
        relatedJobCode          : Association to JobCodes;
        union                   : Association to Unions;
        monthsWithCompany       : Integer;
        payScale                : String(40);
        bidPriorityOverride     : PriorityCode;
        mainLopIndicator        : String(20);
        isActive                : Boolean default true;
        referenceNote           : String(255);
        sourceOperatorId        : String(80);
        sourceLastUpdatedAt     : Timestamp;
  }

  @cds.persistence.skip: true
  entity BidPriorityRuleSets {
    key scenario      : PriorityScenario;
        description   : String(255);
        version       : String(40);
        effectiveFrom : Date;
        effectiveTo   : Date;
        isActive      : Boolean default true;
        createdAt     : Timestamp;
        createdBy     : String(255);
        modifiedAt    : Timestamp;
        modifiedBy    : String(255);
        rules         : Composition of many BidPriorityRules on rules.ruleSet = $self;
  }

  @cds.persistence.skip: true
  entity BidPriorityRules {
    key ID                            : UUID;
        ruleSet                       : Association to BidPriorityRuleSets not null;
        sequence                      : Integer;
        description                   : String(500);
        prioritySource                : PrioritySource;
        priorityCode                              : PriorityCode;
        effectiveFrom                             : Date;
        effectiveTo                               : Date;
        demotionClaimedCheckActive                 : Boolean default false;
        demotionClaimedCheck                       : String(40);
        employeeStatusCheckActive                  : Boolean default false;
        employeeStatusCheckOperator                     : RuleComparisonOperator default 'EQUALS';
        employeeStatusCheck                        : String(80);
        employeeUnionCheckActive                   : Boolean default false;
        employeeUnionCheckOperator                      : RuleComparisonOperator default 'EQUALS';
        employeeUnionCheck                         : String(80);
        employeeFullTimePartTimeCheckActive        : Boolean default false;
        employeeFullTimePartTimeCheckOperator           : RuleComparisonOperator default 'EQUALS';
        employeeFullTimePartTimeCheck              : String(40);
        employeeHourlySalariedCheckActive          : Boolean default false;
        employeeHourlySalariedCheckOperator             : RuleComparisonOperator default 'EQUALS';
        employeeHourlySalariedCheck                : String(40);
        employeePersonnelSubAreaCheckActive        : Boolean default false;
        employeePersonnelSubAreaCheckOperator           : RuleComparisonOperator default 'EQUALS';
        employeePersonnelSubAreaCheck              : String(80);
        positionUnionCheckActive                   : Boolean default false;
        positionUnionCheckOperator                      : RuleComparisonOperator default 'EQUALS';
        positionUnionCheck                         : String(80);
        lopRelationshipCheckActive                 : Boolean default false;
        lopRelationshipCheckOperator                    : RuleComparisonOperator default 'EQUALS';
        lopRelationshipCheck                       : String(80);
        lopPayScaleCheckActive                     : Boolean default false;
        lopPayScaleCheckOperator                        : RuleComparisonOperator default 'EQUALS';
        lopPayScaleCheck                           : String(80);
        headquartersAreaCheckActive                : Boolean default false;
        headquartersAreaCheckOperator                   : RuleComparisonOperator default 'EQUALS';
        headquartersAreaCheck                      : String(40);
        serviceRepresentativeJobCheckActive        : Boolean default false;
        serviceRepresentativeJobCheckOperator           : RuleComparisonOperator default 'EQUALS';
        serviceRepresentativeJobCheck              : String(40);
        minimumMonthsWithCompanyCheckActive        : Boolean default false;
        minimumMonthsWithCompany                   : Integer;
        customCheckCodeActive                      : Boolean default false;
        customCheckCode                            : String(80);
        isActive                                   : Boolean default true;
        stopOnMatch                   : Boolean default true;
        notes                         : String(1000);
        createdAt                     : Timestamp;
        createdBy                     : String(255);
        modifiedAt                    : Timestamp;
        modifiedBy                    : String(255);
        lastChangedAt                 : Timestamp;
        lastChangedBy                 : String(255);
  }

  @cds.persistence.skip: true
  entity BidPriorityRuleArchives {
    key ID               : UUID;
        archiveLabel     : String(180);
        committedScenario: PriorityScenario;
        committedAt      : Timestamp;
        committedBy      : String(255);
        versionSummary   : String(255);
        ruleCount        : Integer;
        snapshotSha256   : String(64);
        snapshotJson     : LargeString;
        createdAt        : Timestamp;
        createdBy        : String(255);
        modifiedAt       : Timestamp;
        modifiedBy       : String(255);
  }

  @cds.persistence.skip: true
  entity HeadquarterBidRights {
    key ID                  : UUID;
        jobCode             : Association to JobCodes;
        laborAgreementDept  : String(80);
        headquarter         : Association to Headquarters;
        personnelSubArea    : String(80);
        beginDate           : Date;
        endDate             : Date;
        bidRightsCode       : String(3);
        isActive            : Boolean default true;
        sourceOperatorId    : String(80);
        sourceLastUpdatedAt : Timestamp;
        notes               : String(500);
  }

  @cds.persistence.skip: true
  entity ServiceRepresentativeJobCodes {
    key ID        : UUID;
        jobCode   : Association to JobCodes not null;
        beginDate : Date;
        endDate   : Date;
        isActive  : Boolean default true;
        notes     : String(500);
  }

  @cds.persistence.skip: true
  entity BidPriorityRuns {
    key ID                   : UUID;
        runId                : String(40);
        posting              : Association to Postings not null;
        postingId            : String(30);
        scenario             : PriorityScenario;
        status               : PriorityRunStatus;
        correlationId        : String(120);
        requestedBy          : String(160);
        requestedAt          : Timestamp;
        startedAt            : Timestamp;
        completedAt          : Timestamp;
        forceReprocess       : Boolean default false;
        configurationVersion : String(40);
        configurationJson    : LargeString;
        totalBids            : Integer;
        processedBids        : Integer;
        matchedBids          : Integer;
        unmatchedBids        : Integer;
        errorBids            : Integer;
        message              : String(1000);
        errorMessage         : LargeString;
        evaluations          : Composition of many BidPriorityEvaluations on evaluations.run = $self;
        snapshots            : Composition of many EmployeeSnapshots on snapshots.run = $self;
  }

  @cds.persistence.skip: true
  entity EmployeeSnapshots {
    key ID                          : UUID;
        run                         : Association to BidPriorityRuns not null;
        bid                         : Association to BidSubmissions not null;
        posting                     : Association to Postings not null;
        position                    : Association to Positions;
        sourceEmployee              : Association to Employees;
        bidEventId                  : String(30);
        postingId                   : String(30);
        positionId                  : String(40);
        employeeId                  : String(20);
        snapshotAt                  : Timestamp;
        sourceEmployeeCreatedAt     : Timestamp;
        sourceEmployeeModifiedAt    : Timestamp;
        positionResolution          : String(40);
        snapshotSchemaVersion       : String(20);
        bidSubmittedAt              : Timestamp;
        bidDisposition              : String(30);
        bidARights                  : Boolean;
        postingStatus               : String(20);
        postingCloseDateTime        : Timestamp;
        postingJobCode              : String(40);
        postingLaborAgreementDept   : String(80);
        postingPriorityScenario     : String(20);
        evaluationScenario          : PriorityScenario;
        positionTitle               : String(160);
        positionJobCode             : String(40);
        positionUnionCode           : String(40);
        positionHeadquarterCode     : String(80);
        positionLocationCode        : String(120);
        positionFullTimePartTime    : String(40);
        positionWorkSchedule        : String(120);
        lanId                       : String(40);
        legalFirstName              : String(80);
        legalLastName               : String(80);
        preferredName               : String(80);
        workEmail                   : String(160);
        personalEmail               : String(160);
        employeeStatus              : String(40);
        employeeEventReason         : String(80);
        employmentType              : String(40);
        employeeClass               : String(40);
        company                     : String(80);
        businessUnit                : String(80);
        division                    : String(80);
        department                  : String(120);
        costCenter                  : String(40);
        supervisorEmployeeId        : String(20);
        locationCode                : String(120);
        headquarterCode             : String(80);
        currentPositionId           : String(40);
        currentJobCode              : String(40);
        laborAgreementDept          : String(80);
        personnelArea               : String(20);
        personnelSubArea            : String(20);
        payScaleArea                : String(20);
        payScaleType                : String(20);
        payScaleGroup               : String(40);
        payScaleLevel               : String(40);
        currentShift                : String(40);
        currentWorkSchedule         : String(120);
        standardWeeklyHours         : Decimal(5,2);
        hireDate                    : Date;
        originalHireDate            : Date;
        adjustedServiceDate         : Date;
        escGoldCircle               : Boolean;
        careerStage                 : String(80);
        probationStatus             : Boolean;
        disciplinaryRestrictionFlag : Boolean;
        disciplinaryRestrictionDate : Date;
        recallLayoffStatus          : String(80);
        rehireEligibility           : String(80);
        qualificationProfileId      : String(80);
        requiredCertificationFlags  : String(500);
        licenseExpirationDates      : String(500);
        medicalFitnessClearanceFlag : Boolean;
        previousBidAwardDate        : Date;
        topOfRateIndicator          : Boolean;
        topOfRateDate               : Date;
        tieBreakCode                : String(40);
        unionCode                   : String(40);
        bidUnitCode                 : String(40);
        aRights                     : Boolean;
        snapshotJson                : LargeString;
  }

  @cds.persistence.skip: true
  entity PostingPositionSnapshots {
    key ID                          : UUID;
        posting                     : Association to Postings not null;
        run                         : Association to BidPriorityRuns not null;
        position                    : Association to Positions;
        postingId                   : String(30);
        positionId                  : String(40);
        snapshotAt                  : Timestamp;
        snapshotSchemaVersion       : String(20);
        positionTitle               : String(160);
        postingDescription          : String(200);
        desiredQualifications       : String(200);
        positionStatus              : String(40);
        effectiveStartDate          : Date;
        targetFillDate              : Date;
        jobCode                     : String(40);
        jobCodeDescription          : String(160);
        jobLevel                    : String(40);
        jobFamily                   : String(120);
        jobSubFamily                : String(120);
        payScaleArea                : String(20);
        payScaleType                : String(20);
        payScaleGroup               : String(40);
        payScaleLevel               : String(40);
        hourlyRateMin               : Decimal(10,2);
        hourlyRateMax               : Decimal(10,2);
        company                     : String(80);
        businessUnit                : String(80);
        division                    : String(80);
        department                  : String(120);
        costCenter                  : String(40);
        region                      : String(80);
        locationCode                : String(120);
        locationDescription         : String(255);
        headquarterCode             : String(80);
        headquarterDescription      : String(255);
        promoDemoArea               : String(80);
        unionCode                   : String(40);
        unionDescription            : String(255);
        workSchedule                : String(120);
        regularTemporary            : String(40);
        fullTimePartTime            : String(40);
        employmentType              : String(40);
        employeeClass               : String(40);
        gasPoolDrugTest             : Boolean;
        frClothing                  : Boolean;
        fieldFacing                 : Boolean;
        transmissionLine            : Boolean;
        classALicense               : Boolean;
        nerc                        : Boolean;
        faa                         : Boolean;
        careerStage                 : String(80);
        managerEmployeeId           : String(20);
        managerName                 : String(160);
        incumbentEmployeeId         : String(20);
        incumbentName               : String(160);
        postingBeginDate            : Date;
        postingEndDate              : Date;
        postingOpenDateTime         : Timestamp;
        postingCloseDateTime        : Timestamp;
        postingJobCode              : String(40);
        postingLaborAgreementDept   : String(80);
        postingQualificationsSummary: String(200);
        priorityScenario            : String(20);
        snapshotJson                : LargeString;
  }

  @cds.persistence.skip: true
  entity BidPriorityEvaluations {
    key ID                     : UUID;
        run                    : Association to BidPriorityRuns not null;
        bid                    : Association to BidSubmissions not null;
        snapshot               : Association to EmployeeSnapshots;
        matchedRule            : Association to BidPriorityRules;
        scenario               : PriorityScenario;
        status                 : PriorityEvalStatus;
        assignedPriority       : PriorityCode;
        matchedRuleSequence    : Integer;
        matchedRuleDescription : String(500);
        evaluatedAt            : Timestamp;
        traceJson              : LargeString;
        errorMessage           : String(1000);
  }

  @cds.persistence.skip: true
  entity UnionRules {
    key ID                      : UUID;
        union                   : String(40);
        source                  : String(20);
        fieldName               : String(80);
        value                   : String(120);
        priority                : String(10);
        sequence                : Integer;
        referenceNote           : String(500);
  }

  @cds.persistence.skip: true
  entity PicklistValues {
    key ID                      : UUID;
        tableName               : String(80);
        sourceSystem            : String(80);
        code                    : String(80);
        description             : String(255);
        parentCode              : String(80);
        richText                : LargeString;
        isActive                : Boolean default true;
  }

  @cds.persistence.skip: true
  entity EmailTemplates {
    key ID                      : UUID;
  templateId       : String not null ;      // e.g., 'offer', 'rejection'
  templateName     : String not null;             // e.g., 'Job Offer'
  templateType     : String not null;             // e.g., 'OFFER', 'REJECTION'
  description      : String;  
  toRecipients   : String(1000);
  ccRecipients   : String(1000);
  bccRecipients  : String(1000);

  // Context tells service where to fetch data
  context          : String not null;             // REQUISITION, BID, POSITION, CANDIDATE

  // Template Content (ALL STORED IN DATABASE!)
  subject          : String not null;             // Email subject with {{variables}}
  bodyHtml         : String;                      // Full HTML body with {{variables}}

  // Metadata
  requiredVariables: array of String;             // Variables needed for this template
  enabled          : Boolean default true;        // Is template active
  version          : Integer default 1;           // Template version

  }

  @cds.persistence.skip: true
  entity EmailMainConfigurations {
    key ID                      : UUID;
        emailType               : String(20);
        variationFactor         : String(500);
        emailDescription        : String(160);
        emTo                    : String(1000);
        ccRecipients            : String(1000);
        bccRecipients           : String(1000);
        responseRecipients      : String(1000);
        subject                 : String(1000);
        body                    : LargeString;
        attachmentCode          : String(120);
        importance              : Integer;
        followUpWait            : Integer;
        followUpOn              : String(80);
        sourceOperatorId        : String(80);
        sourceUpdatedAt         : Timestamp;
        sourceId                : Integer;
        enabled                 : Boolean default true;
        createdAt               : Timestamp;
        createdBy               : String(255);
        modifiedAt              : Timestamp;
        modifiedBy              : String(255);
  }

  @cds.persistence.skip: true
  entity EmailRecipientGroups {
    key ID                      : UUID;
        symbolicName            : String(40);
        emailAddress            : String(500);
        enabled                 : Boolean default true;
        createdAt               : Timestamp;
        createdBy               : String(255);
        modifiedAt              : Timestamp;
        modifiedBy              : String(255);
  }

  @cds.persistence.skip: true
  entity EmailTextBlocks {
    key ID                      : UUID;
        symbolicName            : String(40);
        symbolicText            : LargeString;
        enabled                 : Boolean default true;
        createdAt               : Timestamp;
        createdBy               : String(255);
        modifiedAt              : Timestamp;
        modifiedBy              : String(255);
  }

  @cds.persistence.skip: true
  entity EmailTemplateVariables {
    key ID                      : UUID;
        canonicalName           : String(80);
        displayToken            : String(100);
        aliases                 : String(500);
        resolutionType          : String(30);
        resolverKey             : String(100);
        description             : String(300);
        defaultValue            : String(500);
        enabled                 : Boolean default true;
        createdAt               : Timestamp;
        createdBy               : String(255);
        modifiedAt              : Timestamp;
        modifiedBy              : String(255);
  }

  @cds.persistence.skip: true
  entity EmailLogs {
    key ID                      : UUID;
        templateCode            : String(20);
        status                  : EmailStatus default 'Logged';
        bidId                   : String(36);
        bidEventId              : String(30);
        actionType              : Integer;
        actionReasonId          : Integer;
        actionReasonCode        : String(10);
        actionReasonDescription : String(100);
        loggedBy                : String(255);
        loggedAt                : Timestamp;
        toRecipients            : String(1000);
        ccRecipients            : String(1000);
        bccRecipients           : String(1000);
        subject                 : String(500);
        body                    : LargeString;
        contextJson             : LargeString;
        errorMessage            : String(1000);
        queuedAt                : Timestamp;
        sentAt                  : Timestamp;
  }

  @cds.persistence.skip: true
  entity ReportCatalog {
    key ID                      : UUID;
        reportCode              : String(40);
        title                   : String(160);
        category                : String(80);
        description             : String(500);
        targetEntity            : String(80);
        appId                   : String(120);
        isActive                : Boolean default true;
  }

  @cds.persistence.skip: true
  entity Unions {
    key code                    : String(40);
        description             : String(255);
  }

  @cds.persistence.skip: true
  entity VacancyReasons {
    key code                    : String(80);
        description             : String(255);
  }

  // ─── Report Views (pre-joined at DB level) ─────────────────────────────────

  @cds.persistence.skip: true
  entity JobAwardReportView {
    key ID                  : UUID;
        jobTitle            : String(160);
        reqNumber           : String(30);
        headquarters        : String(255);
        department          : String(120);
        bidCode             : String(40);
        controlDate         : Date;
        contractSection     : String(80);
        successfulBidderLast : String(80);
        successfulBidderFirst: String(80);
        employmentDate      : Date;
  }

  @cds.persistence.skip: true
  entity BypassReportView {
    key ID                    : UUID;
        union                 : String(40);
        unionDescription      : String(255);
        requisitionId         : String(30);
        requisitionStatusDate : Timestamp;
        positionTitle         : String(160);
        headquarters          : String(255);
        bidCode               : String(40);
        employeeName          : String(160);
        employeeId            : String(20);
        actionDate            : Date;
        actionReason          : String(100);
        bidPriority           : String(3);
  }

  @cds.persistence.skip: true
  entity WithdrawnReportView {
    key ID                    : UUID;
        union                 : String(40);
        unionDescription      : String(255);
        actionDate            : Date;
        employeeName          : String(160);
        employeeId            : String(20);
        positionTitle         : String(160);
        requisitionId         : String(30);
        headquarters          : String(255);
        bidCode               : String(40);
        disposition           : String(30);
  }

  @cds.persistence.skip: true
  entity UraReportView {
    key ID               : UUID;
        jobTitle         : String(160);
        reqNumber        : String(30);
        headquarters     : String(255);
        contractSection  : String(80);
        reason           : String(80);
  }

  // ─── Enhanced Report Views (DB-level filtering) ────────────────────────────

  @cds.persistence.skip: true
  entity AwardsReportView {
    key ID                    : UUID;
        union                 : String(40);
        unionDescription      : String(255);
        awardDispositionDate  : Timestamp;
        awardDispositionCode  : Integer;
        employeeName          : String(160);
        employeeId            : String(20);
        positionTitle         : String(160);
        requisitionId         : String(30);
        headquarters          : String(255);
        bidCode               : String(40);
        contractSection       : String(80);
        howFilled             : String(80);
        reportDate            : Date;
  }

  @cds.persistence.skip: true
  entity NoQualBidderReportView {
    key ID                    : UUID;
        union                 : String(40);
        unionDescription      : String(255);
        awardDispositionDate  : Timestamp;
        employeeName          : String(160);
        employeeId            : String(20);
        positionTitle         : String(160);
        requisitionId         : String(30);
        headquarters          : String(255);
        bidCode               : String(40);
        contractSection       : String(80);
        howFilled             : String(80);
        howFilledCode         : Integer;
        priorityScenario      : String(20);
  }

}
