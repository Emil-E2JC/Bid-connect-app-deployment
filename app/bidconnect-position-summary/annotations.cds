using htr.e0006.bidconnect.leader.LeaderService as service from '../../srv/LeaderService';


// ─────────────────────────────────────────────────────────────────────────────
// ELIGIBLE POSITIONS — Filter Bar
// ─────────────────────────────────────────────────────────────────────────────

annotate service.EligiblePositions with @(
    UI.SelectionFields #filterBarMacro : [
        positionId,
        positionTitle,
        locationCode,
        headquarterCode,
        unionCode,
    ]
);


// ─────────────────────────────────────────────────────────────────────────────
// ELIGIBLE POSITIONS — Table Columns
// Compact default widths keep all business fields in one row on wide desktop
// screens. Importance levels drive the responsive Show/Hide Details behavior
// when the available width is smaller.
// ─────────────────────────────────────────────────────────────────────────────

annotate service.EligiblePositions with @(
    UI.LineItem : [
        {
            $Type : 'UI.DataField',
            Value : positionId,
            Label : 'Position ID',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '7rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : positionTitle,
            Label : 'Position Title',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '13rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : requisitionId,
            Label : 'Active Requisition',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '8.5rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : requisitionStatus,
            Label : 'Requisition Status',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '8rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : requisitionApprovalStatus,
            Label : 'Req Approval Status',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '9rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : reviewBiddersCount,
            Label : 'No. of Bidders for Review',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '7rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : jobCodeId,
            Label : 'Job Code',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '6.5rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : jobTitle,
            Label : 'Job Title',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : unionDescription,
            Label : 'Union',
            ![@UI.Importance] : #Low,
            ![@HTML5.CssDefaults] : { width : '9rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : locationDescription,
            Label : 'Location',
            ![@UI.Importance] : #Low,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : headquarterName,
            Label : 'Headquarters',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '9rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : managerName,
            Label : 'Manager',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '8rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : incumbentName,
            Label : 'Incumbent/Prev Holder',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '12rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : regularTemporary,
            Label : 'Reg/Temp',
            ![@UI.Importance] : #Low,
            ![@HTML5.CssDefaults] : { width : '6.5rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : fullTimePartTime,
            Label : 'FT/PT',
            ![@UI.Importance] : #Low,
            ![@HTML5.CssDefaults] : { width : '5rem' },
        },
    ]
);

annotate service.EligiblePositions with @Capabilities.FilterRestrictions: {
    NonFilterableProperties: [ reviewBiddersCount ]
};


// ─────────────────────────────────────────────────────────────────────────────
// ELIGIBLE POSITIONS — Field Labels, Display Texts & Value Helps
// The table uses flattened scalar display fields. This prevents the association
// and foreign-key variants from appearing as duplicate personalization columns.
// ─────────────────────────────────────────────────────────────────────────────

annotate service.EligiblePositions with {
    positionId       @Common.Label : 'Position ID';
    positionTitle    @Common.Label : 'Position Title';
    requisitionId    @Common.Label : 'Requisition ID';
    requisitionStatus @Common.Label : 'Requisition Status';
    requisitionApprovalStatus @Common.Label : 'Req Approval Status';
    jobCodeId          @Common.Label : 'Job Code';
    jobTitle           @Common.Label : 'Job Title';
    unionDescription   @Common.Label : 'Union';
    locationDescription @Common.Label : 'Location';
    headquarterName    @Common.Label : 'Headquarters';
    managerName        @Common.Label : 'Manager';
    incumbentName      @Common.Label : 'Incumbent/Prev Holder';
    regularTemporary   @Common.Label : 'Regular/Temporary';
    fullTimePartTime   @Common.Label : 'Full-Time/Part-Time';
    reviewBiddersCount @Common.Label : 'Review Bidders';
    createdAt          @UI.Hidden;
    modifiedAt         @UI.Hidden;
    createdBy          @UI.Hidden;
    modifiedBy         @UI.Hidden;
};

// Location — display description while filtering with the location code
annotate service.EligiblePositions with {
    locationCode @(
        Common.Label : 'Location',
        Common.Text : locationDescription,
        Common.TextArrangement : #TextLast,
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'Locations',
            Parameters     : [
                {
                    $Type             : 'Common.ValueListParameterInOut',
                    LocalDataProperty : locationCode,
                    ValueListProperty : 'code',
                },
                {
                    $Type             : 'Common.ValueListParameterDisplayOnly',
                    ValueListProperty : 'description',
                },
            ],
        },
        Common.ValueListWithFixedValues : true,
    )
};

// Headquarter — display name while filtering with the headquarter code
annotate service.EligiblePositions with {
    headquarterCode @(
        Common.Label : 'Headquarters',
        Common.Text : headquarterName,
        Common.TextArrangement : #TextLast,
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'Headquarters',
            Parameters     : [
                {
                    $Type             : 'Common.ValueListParameterInOut',
                    LocalDataProperty : headquarterCode,
                    ValueListProperty : 'code',
                },
                {
                    $Type             : 'Common.ValueListParameterDisplayOnly',
                    ValueListProperty : 'name',
                },
            ],
        },
        Common.ValueListWithFixedValues : true,
    )
};

// Union — display description while filtering with the union code
annotate service.EligiblePositions with {
    unionCode @(
        Common.Label : 'Union',
        Common.Text : unionDescription,
        Common.TextArrangement : #TextOnly,
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'Unions',
            Parameters     : [
                {
                    $Type             : 'Common.ValueListParameterInOut',
                    LocalDataProperty : unionCode,
                    ValueListProperty : 'code',
                },
                {
                    $Type             : 'Common.ValueListParameterDisplayOnly',
                    ValueListProperty : 'description',
                },
            ],
        },
        Common.ValueListWithFixedValues : true,
    )
};


// ─────────────────────────────────────────────────────────────────────────────
// LOCATIONS / HEADQUARTER / UNIONS — Text annotations
// ─────────────────────────────────────────────────────────────────────────────

annotate service.Locations with {
    code @(
        Common.Text                    : description,
        Common.Text.@UI.TextArrangement : #TextLast,
    )
};

annotate service.Headquarters with {
    code @(
        Common.Text                    : name,
        Common.Text.@UI.TextArrangement : #TextLast,
    )
};

annotate service.Unions with {
    code @(
        Common.Text                    : description,
        Common.Text.@UI.TextArrangement : #TextOnly,
    )
};


// ─────────────────────────────────────────────────────────────────────────────
// REQUISITIONS — Object Page
// ─────────────────────────────────────────────────────────────────────────────

annotate service.Requisitions with @(
    UI.HeaderInfo : {
        TypeName       : 'Create Requisitions',
        TypeNamePlural : 'Create Requisitions',
        Title          : {
            $Type : 'UI.DataField',
            Value : requisitionId,
        },
        Description    : {
            $Type : 'UI.DataField',
            Value : requisitionHeaderStatus,
        },
    },
    UI.Facets : [
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Position Details',
            ID     : 'PositionInfoFacet',
            Target : '@UI.FieldGroup#PositionInfo',
        },
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Job Description & Qualifications',
            ID     : 'JobDescFacet',
            Target : '@UI.FieldGroup#JobDescription',
        },
    ],
    UI.FieldGroup #PositionInfo : {
        $Type : 'UI.FieldGroupType',
        Data  : [
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.positionId,
                Label : 'Position ID',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.positionTitle,
                Label : 'Position Title',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.jobCode.description,
                Label : 'Job',
            },
            {
                $Type : 'UI.DataField',
                Value : jobLevelDescription,
                Label : 'Job Level',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.location.description,
                Label : 'Location',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.headquarter.description,
                Label : 'Headquarter',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.union.description,
                Label : 'Union',
            },
            {
                $Type : 'UI.DataField',
                Value : managerName,
                Label : 'Manager',
            },
            {
                $Type : 'UI.DataField',
                Value : status,
                Label : 'Requisition Status',
            },
        ],
    },
    UI.FieldGroup #JobDescription : {
        $Type : 'UI.FieldGroupType',
        Data  : [
            {
                $Type : 'UI.DataField',
                Value : postingDescription,
                Label : 'Job Description',
            },
            {
                $Type : 'UI.DataField',
                Value : desiredQualifications,
                Label : 'Desired Qualifications',
            },
        ],
    },
);

annotate service.Requisitions with {
    requisitionId         @Common.Label : 'Requisition ID';
    status                @Common.Label : 'Status';
    awardDisposition        @Common.Label : 'Award Disposition';
    contractSection         @Common.Label : 'Contract Section';
    howFilledOption         @Common.Label : 'How Filled';
    otherAgreement          @Common.Label : 'Other Agreement';
    reasonForVacancy      @Common.Label : 'Reason for Vacancy'      @Common.FieldControl : #Mandatory;
    postingDescription    @Common.Label : 'Job Description'         @Common.FieldControl : #ReadOnly;
    desiredQualifications @Common.Label : 'Desired Qualifications'  @Common.FieldControl : #ReadOnly;
};

// Requisition drafts are navigated away from with the custom Back action.
// Suppress the generic destructive Delete action in the Object Page header.
annotate service.Requisitions with @Capabilities.DeleteRestrictions : {
    Deletable : false
};

annotate service.Requisitions with {
    workSchedule @Common.Label : 'Work Schedule';
    managerName  @Common.Label : 'Manager' @Common.FieldControl : #ReadOnly;
    createdAt    @UI.Hidden;
    modifiedAt   @UI.Hidden;
    createdBy    @UI.Hidden;
    modifiedBy   @UI.Hidden;
};


// ─────────────────────────────────────────────────────────────────────────────
// LEADER REVIEW BIDS — Table on Requisition Object Page
// ─────────────────────────────────────────────────────────────────────────────

annotate service.LeaderReviewBids with @(
    UI.LineItem #LeaderReviewBids : [
        { $Type : 'UI.DataField', Value : bidderName,     Label : 'Bidder Name',             ![@UI.Importance] : #High, ![@HTML5.CssDefaults] : { width : '10rem' } },
        { $Type : 'UI.DataField', Value : jobTitle,       Label : 'Current Job',             ![@UI.Importance] : #High, ![@HTML5.CssDefaults] : { width : '12rem' } },
        { $Type : 'UI.DataField', Value : headquarters,   Label : 'Current Headquarters',    ![@UI.Importance] : #High, ![@HTML5.CssDefaults] : { width : '10rem' } },
        { $Type : 'UI.DataField', Value : resumeFileName, Label : 'Resume',                  ![@UI.Importance] : #High, ![@HTML5.CssDefaults] : { width : '11rem' } },
        { $Type : 'UI.DataField', Value : leaderFeedback, Label : 'Hiring Leader Feedback',  ![@UI.Importance] : #High, ![@HTML5.CssDefaults] : { width : '11rem' } },
    ]
);

annotate service.LeaderReviewBids with {
    bidderName        @Common.Label : 'Bidder Name';
    jobTitle          @Common.Label : 'Current Job';
    headquarters      @Common.Label : 'Current Headquarters';
    resumeFileName    @Common.Label : 'Resume';
    leaderFeedback    @Common.Label : 'Hiring Leader Feedback';
};
