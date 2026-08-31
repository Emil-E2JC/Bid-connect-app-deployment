using htr.e0006.bidconnect.cjbt.CjbtService as service from '../../srv/CjbtService';
using from '../../srv/external/BidConnectExternalService';


// ─────────────────────────────────────────────────────────────────────────────
// REQUISITIONS — Filter Bar, Table, Object Page
// ─────────────────────────────────────────────────────────────────────────────

annotate service.Requisitions with @(

    // ── Filter Bar (SelectionFields for macros:FilterBar) ──
    UI.SelectionFields #filterBarMacro : [
        requisitionId,
        primaryPosition_positionId,
        activePosting,
        status,
        approvalStatus,
        jobCode_code,
        bidCode,
        primaryPosition.headquarter_code,
        primaryPosition.location_code,
        primaryPosition.union_code,
        submittedAt,
    ],

    // ── Main Table (LineItem for macros:Table) ──
    UI.LineItem #tableRequisition : [
        {
            $Type : 'UI.DataField',
            Value : requisitionId,
            Label : 'Requisition ID',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '8rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : primaryPosition_positionId,
            Label : 'Position ID',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '8rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : status,
            Label : 'Status',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '6.5rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : requisitionStatusReason.ReqStatReasDesc,
            Label : 'Status Reason',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '12rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : approvalStatus,
            Label : 'Approval Status',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '8rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : jobCode.description,
            Label : 'Job Title',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '12rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : primaryPosition.headquarter.description,
            Label : 'Headquarters',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '11rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : primaryPosition.union.description,
            Label : 'Union',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : hiringLeaderName,
            Label : 'Hiring Leader',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '9rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : activePosting,
            Label : 'Posting',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '9rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : bidCode,
            Label : 'Bid Code',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '7rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : bidsReceivedCount,
            Label : 'No. of Active Bids',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '8rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : submittedAt,
            Label : 'Submitted At',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '11rem' },
            ![@UI.Hidden],
        },
    ],

    UI.HeaderInfo : {
        TypeName       : 'Requisition Details',
        TypeNamePlural : 'Requisition Details',
        Title          : {
            $Type : 'UI.DataField',
            Value : requisitionPageTitle,
        },
        Description    : {
            $Type : 'UI.DataField',
            Value : requisitionHeaderStatus,
        },
    },

    // Draft requisitions now use the same Position → Job Description →
    // Requisition Details sequence as the Create Requisitions application.
    UI.Facets : [
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Position Details',
            ID     : 'PositionDetails',
            Target : '@UI.FieldGroup#PositionInfo',
        },
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Job Description & Qualifications',
            ID     : 'JobDescFacet',
            Target : '@UI.FieldGroup#JobDescription',
        },
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Postings',
            ID     : 'Postings',
            Target : 'postingLinks/@UI.LineItem#Postings',
        },
    ],

    UI.FieldGroup #PositionInfo : {
        $Type : 'UI.FieldGroupType',
        Data  : [
            {
                $Type : 'UI.DataField',
                Value : requisitionId,
                Label : 'Requisition ID',
            },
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
                Value : jobCode.description,
                Label : 'Job',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.location.description,
                Label : 'Location',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.headquarter.description,
                Label : 'Headquarters',
            },
            {
                $Type : 'UI.DataField',
                Value : pointOfAssembly,
                Label : 'Point of Assembly',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.union.description,
                Label : 'Union',
            },
            {
                $Type : 'UI.DataField',
                Value : hiringLeaderName,
                Label : 'Hiring Leader',
            },
            {
                $Type : 'UI.DataField',
                Value : laborAgreementDept,
                Label : 'Labor Agreement Dept',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.fullTimePartTime,
                Label : 'FT/PT',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.classALicense,
                Label : 'Class A License',
            },
            {
                $Type : 'UI.DataField',
                Value : overDriverVehicleRatio,
                Label : 'Over Driver/Vehicle Ratio',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.gasPoolDrugTest,
                Label : 'Gas Pool DOT Drug Test',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.nerc,
                Label : 'NERC',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.faa,
                Label : 'FAA Covered Job',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.fieldFacing,
                Label : 'Field Facing',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.frClothing,
                Label : 'FR Clothing',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.transmissionLine,
                Label : 'Transmission Line',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.employmentType,
                Label : 'Employment Type',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.employeeClass,
                Label : 'Employee Class',
            },
            {
                $Type : 'UI.DataField',
                Value : primaryPosition.region,
                Label : 'Region',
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


// ─────────────────────────────────────────────────────────────────────────────
// REQUISITIONS — Field Labels & Value Helps
// ─────────────────────────────────────────────────────────────────────────────

annotate service.Requisitions with {
    requisitionId  @Common.Label : 'Requisition ID';
    primaryPosition_positionId @Common.Label : 'Position ID';
    activePosting  @Common.Label : 'Posting';
    postingId      @Common.Label : 'Posting' @UI.Hidden : true;
    activePostingsCount @UI.Hidden : true;
    status         @Common.Label : 'Status';
    requisitionStatusReason @Common.Label : 'Requisition Status Reason';
    awardDisposition        @Common.Label : 'Award Disposition';
    contractSection         @Common.Label : 'Contract Section';
    howFilledOption         @Common.Label : 'How Filled';
    otherAgreement          @Common.Label : 'Other Agreement';
    approvalStatus @Common.Label : 'Approval Status';
    submittedAt    @Common.Label : 'Submitted At';
    bidCode        @Common.Label : 'Bid Code';
    hiringLeaderName @Common.Label : 'Hiring Leader';
    bidsReceivedCount @Common.Label : 'No. of Active Bids';
    requisitionPageTitle @Common.Label : 'Requisition Details';
};

// ── Search and Select Value Helps for Requisition ID, Posting, Bid Code ──

annotate service.Requisitions with {
    requisitionId @(
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'Requisitions',
            Parameters     : [
                {
                    $Type             : 'Common.ValueListParameterInOut',
                    LocalDataProperty : requisitionId,
                    ValueListProperty : 'requisitionId',
                },
                {
                    $Type             : 'Common.ValueListParameterDisplayOnly',
                    ValueListProperty : 'status',
                },
            ],
            Label : 'Requisition ID',
        },
    )
};

annotate service.Requisitions with {
    activePosting @(
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'Postings',
            Parameters     : [
                {
                    $Type             : 'Common.ValueListParameterInOut',
                    LocalDataProperty : activePosting,
                    ValueListProperty : 'postingId',
                },
                {
                    $Type             : 'Common.ValueListParameterDisplayOnly',
                    ValueListProperty : 'status',
                },
            ],
            Label : 'Posting',
        },
    )
};

annotate service.Requisitions with {
    bidCode @(
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'BidCodes',
            Parameters     : [
                {
                    $Type             : 'Common.ValueListParameterInOut',
                    LocalDataProperty : bidCode,
                    ValueListProperty : 'ShortDesc',
                },
                {
                    $Type             : 'Common.ValueListParameterDisplayOnly',
                    ValueListProperty : 'LongDesc',
                },
            ],
            Label : 'Bid Code',
        },
    )
};

// Status — Fixed dropdown (small list of enum values)
annotate service.Requisitions with {
    status @(
        Common.ValueListWithFixedValues : true,
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'RequisitionStatusPicklist',
            Parameters     : [{
                $Type             : 'Common.ValueListParameterInOut',
                LocalDataProperty : status,
                ValueListProperty : 'code'
            }]
        }
    )
};

// Approval Status — Fixed dropdown (small list of enum values)
annotate service.Requisitions with {
    approvalStatus @(
        Common.ValueListWithFixedValues : true,
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'ApprovalStatusPicklist',
            Parameters     : [{
                $Type             : 'Common.ValueListParameterInOut',
                LocalDataProperty : approvalStatus,
                ValueListProperty : 'code'
            }]
        }
    )
};

// Job Code — Fixed dropdown with text display
annotate service.Requisitions with {
    jobCode @(
        Common.Label : 'Job Code',
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'JobCodes',
            Parameters     : [
                {
                    $Type             : 'Common.ValueListParameterInOut',
                    LocalDataProperty : jobCode_code,
                    ValueListProperty : 'code',
                },
            ],
            Label : 'Job Code',
        },
        Common.ValueListWithFixedValues : true,
    )
};

annotate service.JobCodes with {
    code @(
        Common.Text                    : description,
        Common.Text.@UI.TextArrangement : #TextOnly,
    )
};

// Headquarter — Standard popover (could grow)
annotate service.Positions with {
    positionId @Common.Label : 'Position ID';
    headquarter_code @(
        Common.Text : headquarter.name,
        Common.TextArrangement : #TextLast,
    );

    location_code @(
        Common.Text : location.description,
        Common.TextArrangement : #TextLast,
    );
};

annotate service.Positions with {
    headquarter @(
        Common.Label : 'Headquarters',
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'Headquarters',
            Parameters     : [
                {
                    $Type             : 'Common.ValueListParameterInOut',
                    LocalDataProperty : headquarter_code,
                    ValueListProperty : 'code',
                },
                {
                    $Type             : 'Common.ValueListParameterDisplayOnly',
                    ValueListProperty : 'name',
                },
            ],
            Label : 'Headquarters',
        },
    )
};

annotate service.Headquarters with {
    code @(
        Common.Text                    : name,
        Common.Text.@UI.TextArrangement : #TextLast,
    )
};

// Location — Fixed dropdown (small dataset)
annotate service.Positions with {
    location @(
        Common.Label : 'Location',
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'Locations',
            Parameters     : [
                {
                    $Type             : 'Common.ValueListParameterInOut',
                    LocalDataProperty : location_code,
                    ValueListProperty : 'code',
                },
                {
                    $Type             : 'Common.ValueListParameterDisplayOnly',
                    ValueListProperty : 'description',
                },
            ],
            Label : 'Location',
        },
        Common.ValueListWithFixedValues : true,
    )
};

annotate service.Locations with {
    code @(
        Common.Text                    : description,
        Common.Text.@UI.TextArrangement : #TextLast,
    )
};

// Union — Fixed dropdown (small list)
annotate service.Positions with {
    union @(
        Common.Label : 'Union',
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'Unions',
            Parameters     : [
                {
                    $Type             : 'Common.ValueListParameterInOut',
                    LocalDataProperty : union_code,
                    ValueListProperty : 'code',
                },
                {
                    $Type             : 'Common.ValueListParameterDisplayOnly',
                    ValueListProperty : 'description',
                },
            ],
            Label : 'Union',
        },
        Common.ValueListWithFixedValues : true,
    )
};

annotate service.Unions with {
    code @(
        Common.Text                    : description,
        Common.Text.@UI.TextArrangement : #TextOnly,
    )
};


// ─────────────────────────────────────────────────────────────────────────────
// REQUISITION-POSTING LINKS — Postings visible for each Requisition
// ─────────────────────────────────────────────────────────────────────────────

annotate service.PostingRequisitions with @(
    UI.LineItem #Postings : [
        {
            $Type : 'UI.DataField',
            Value : posting.postingId,
            Label : 'Posting ID',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '7rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : posting.postingDescription,
            Label : 'Description',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '14rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : posting.status,
            Label : 'Status',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '6rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : posting.beginDate,
            Label : 'Start Date',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : posting.endDate,
            Label : 'End Date',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
    ]
);

// ─────────────────────────────────────────────────────────────────────────────
// POSTINGS — LineItem and Object Page
// ─────────────────────────────────────────────────────────────────────────────

annotate service.Postings with @(
    UI.Facets : [
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Requisition Details',
            ID     : 'RequisitionDetails',
            Target : '@UI.FieldGroup#RequisitionDetails',
        },
    ],
    UI.FieldGroup #RequisitionDetails : {
        $Type : 'UI.FieldGroupType',
        Data  : [
            {
                $Type : 'UI.DataField',
                Value : requisition.requisitionId,
                Label : 'Requisition ID',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.status,
                Label : 'Requisition Status',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.requisitionStatusReason.ReqStatReasDesc,
                Label : 'Requisition Status Reason',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.awardDisposition.AwardDispStatDesc,
                Label : 'Award Disposition',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.contractSection,
                Label : 'Contract Section',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.howFilledOption.HowFilledDesc,
                Label : 'How Filled',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.otherAgreement,
                Label : 'Other Agreement',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.approvalStatus,
                Label : 'Approval Status',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.bidCode,
                Label : 'Bid Code',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.primaryPosition.headquarter.description,
                Label : 'Headquarters',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.primaryPosition.location.description,
                Label : 'Location',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.approvedBy.workEmail,
                Label : 'Approved By',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.hiringLeader.workEmail,
                Label : 'Hiring Leader',
            },
        ],
    },
    UI.FieldGroup #PostingInformation : {
        $Type : 'UI.FieldGroupType',
        Data  : [],
    },
    UI.LineItem #Postings : [
        {
            $Type : 'UI.DataField',
            Value : postingId,
            Label : 'Posting ID',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '7rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : postingDescription,
            Label : 'Description',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '14rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : status,
            Label : 'Status',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '6rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : beginDate,
            Label : 'Start Date',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : endDate,
            Label : 'End Date',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
    ],
    UI.HeaderInfo : {
        TypeName       : 'Posting',
        TypeNamePlural : 'Postings',
        Title          : {
            $Type : 'UI.DataField',
            Value : postingId,
        },
        Description    : {
            $Type : 'UI.DataField',
            Value : status,
        },
    },
);


// ─────────────────────────────────────────────────────────────────────────────
// BID SUBMISSIONS — LineItem (Bid List table) and Object Page
// ─────────────────────────────────────────────────────────────────────────────

annotate service.BidSubmissions with @(
    UI.Facets : [
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Employee Detail',
            ID     : 'EmployeeDetail',
            Target : '@UI.FieldGroup#EmployeeDetail',
        },
        {
            $Type  : 'UI.CollectionFacet',
            Label  : 'Eligibility Details',
            ID     : 'EligibilityDetails',
            Facets : [],
        },
        {
            $Type  : 'UI.CollectionFacet',
            Label  : 'Active PD Records',
            ID     : 'ActivePDRecords',
            Facets : [],
        },
    ],
    UI.FieldGroup #EmployeeDetail : {
        $Type : 'UI.FieldGroupType',
        Data  : [
            {
                $Type : 'UI.DataField',
                Value : employee.employeeId,
                Label : 'Employee ID',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.legalFirstName,
                Label : 'First Name',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.legalLastName,
                Label : 'Last Name',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.lanId,
                Label : 'LAN ID',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.employmentType,
                Label : 'Employment Type',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.headquarter.description,
                Label : 'Headquarters',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.location.description,
                Label : 'Location',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.union.description,
                Label : 'Union',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.currentJobCode.description,
                Label : 'Current Job',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.currentPosition.positionTitle,
                Label : 'Current Position Title',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.currentPosition.positionId,
                Label : 'Current Position ID',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.currentPosition.workSchedule,
                Label : 'Work Schedule',
            },
            {
                $Type : 'UI.DataField',
                Value : employee.currentPosition.manager.employeeId,
                Label : 'Manager Employee ID',
            },
        ],
    },
);

annotate service.BidSubmissions with @(
    // Bidder Summary — default column order per CJBT requirements:
    // Sequence#, Bid Priority, Last Name, First Name, Headquarters, Job,
    // Union Start Date, TieBreaker, Last Action, Action Reason, Action Date, Requisition ID
    UI.LineItem #Bids : [
        {
            $Type : 'UI.DataField',
            Value : bidSequence,
            Label : 'Sequence#',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '5.5rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : bidPriority,
            Label : 'Bid Priority',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '5.5rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : employee.legalLastName,
            Label : 'Last Name',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '8rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : employee.legalFirstName,
            Label : 'First Name',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '8rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : employee.headquarter.description,
            Label : 'Headquarters',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : employee.currentJobCode.description,
            Label : 'Job',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : employee.adjustedServiceDate,
            Label : 'Union Start Date',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '9rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : tieBreakCode,
            Label : 'TieBreaker',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '7rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : lastAction.ActionDesc,
            Label : 'Last Action',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '9rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : lastActionReason.ActionRsnDesc,
            Label : 'Action Reason',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : lastActionDate,
            Label : 'Action Date',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '9rem' },
            ![@UI.Hidden],
        },
        {
            $Type : 'UI.DataField',
            Value : award.requisition.requisitionId,
            Label : 'Requisition ID',
            ![@UI.Importance] : #Medium,
            ![@HTML5.CssDefaults] : { width : '8rem' },
        },
    ]
);

annotate service.BidSubmissions with {
    bidSequence        @Common.Label : 'Sequence';
    disposition        @Common.Label : 'Disposition';
    bidPriority        @Common.Label : 'Priority';
    submissionDateTime @Common.Label : 'Submission Date';
    tieBreakCode       @Common.Label : 'Tie-Break Code';
};

annotate service.Postings with {
    postingOpenDateTime  @Common.Label : 'Start Date';
    postingCloseDateTime @Common.Label : 'End Date';
    createdAt            @UI.Hidden;
    modifiedAt           @UI.Hidden;
    createdBy            @UI.Hidden;
    modifiedBy           @UI.Hidden;
};

annotate service.Requisitions with {
    submittedAt @Common.Label : 'Submitted At';
    createdAt   @UI.Hidden;
    modifiedAt  @UI.Hidden;
    createdBy   @UI.Hidden;
    modifiedBy  @UI.Hidden;
};

annotate service.BidSubmissions with {
    submissionDateTime @Common.Label : 'Submission Date';
    lastActionDate     @Common.Label : 'Action Date';
    createdAt          @UI.Hidden;
    modifiedAt         @UI.Hidden;
    createdBy          @UI.Hidden;
    modifiedBy         @UI.Hidden;
};


// ─────────────────────────────────────────────────────────────────────────────
// BID ACTIONS — LineItem (Action History table)
// ─────────────────────────────────────────────────────────────────────────────

annotate service.BidActions with @(
    UI.LineItem : [
        {
            $Type : 'UI.DataField',
            Value : effectiveDate,
            Label : 'Date',
        },
        {
            $Type : 'UI.DataField',
            Value : action.description,
            Label : 'Action',
        },
        {
            $Type : 'UI.DataField',
            Value : reason.description,
            Label : 'Reason',
        },
        {
            $Type : 'UI.DataField',
            Value : disposition,
            Label : 'Disposition',
        },
        {
            $Type : 'UI.DataField',
            Value : notes,
            Label : 'Notes',
        },
    ]
);
