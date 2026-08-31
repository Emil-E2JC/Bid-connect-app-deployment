using htr.e0006.bidconnect.candidate.CandidateService as service from '../../srv/CandidateService';


// ─────────────────────────────────────────────────────────────────────────────
// POSTINGS — Filter Bar
// ─────────────────────────────────────────────────────────────────────────────

annotate service.Postings with @(
    UI.SelectionFields : [
        jobCode_code,
        status,
        requisition.primaryPosition.headquarter_code,
        requisition.primaryPosition.union_code,
    ],
    UI.SelectionVariant #ActivePostings : {
        SelectOptions : [{
            PropertyName : status,
            Ranges       : [{
                Sign   : #I,
                Option : #EQ,
                Low    : 'Active'
            }]
        }]
    }
);


// ─────────────────────────────────────────────────────────────────────────────
// POSTINGS — Table Columns (Active Postings tab)
// ─────────────────────────────────────────────────────────────────────────────

annotate service.Postings with @(
    UI.LineItem : [
        {
            $Type : 'UI.DataField',
            Value : postingId,
            Label : 'Posting ID',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '7rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : requisition.bidCode,
            Label : 'Bid Code',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '6rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : currentUserBidStatus,
            Label : 'My Bid',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '6rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : jobCode.description,
            Label : 'Job Title',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '11rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : requisition.primaryPosition.headquarter.name,
            Label : 'Headquarters Name',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '11rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : beginDate,
            Label : 'Posting Start Date',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '9rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : endDate,
            Label : 'Posting End Date',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '9rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : requisition.primaryPosition.union.description,
            Label : 'Union',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : requisition.primaryPosition.fullTimePartTime,
            Label : 'FT/PT',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '5rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : requisition.primaryPosition.workSchedule,
            Label : 'Work Schedule',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '8rem' },
        },
    ]
);


// ─────────────────────────────────────────────────────────────────────────────
// POSTINGS — Object Page (Posting Detail)
// ─────────────────────────────────────────────────────────────────────────────

annotate service.Postings with @(
    UI.HeaderInfo : {
        TypeName       : 'Submit Bid',
        TypeNamePlural : 'Submit Bids',
        Title          : {
            $Type : 'UI.DataField',
            Value : submitBidTitle,
        },
        Description    : {
            $Type : 'UI.DataField',
            Value : jobCode.description,
        },
    },
    UI.Facets : [
        {
            $Type  : 'UI.ReferenceFacet',
            ID     : 'PostingInformationFacet',
            Label  : 'Posting Information',
            Target : '@UI.FieldGroup#PostingInformationForm',
        },
    ],
    UI.FieldGroup #PostingInformationForm : {
        Data : [
            {
                $Type : 'UI.DataField',
                Value : postingId,
                Label : 'Posting ID',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.bidCode,
                Label : 'Bid Code',
            },
            {
                $Type : 'UI.DataField',
                Value : bidCodeNotes,
                Label : 'Bid Code Notes',
            },
            {
                $Type : 'UI.DataField',
                Value : jobCode.description,
                Label : 'Job Title',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.primaryPosition.headquarter.name,
                Label : 'Headquarters Name',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.primaryPosition.union.description,
                Label : 'Union',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.primaryPosition.fullTimePartTime,
                Label : 'FT/PT',
            },
            {
                $Type : 'UI.DataField',
                Value : requisition.primaryPosition.workSchedule,
                Label : 'Work Schedule',
            },
            {
                $Type : 'UI.DataField',
                Value : beginDate,
                Label : 'Posting Start Date',
            },
            {
                $Type : 'UI.DataField',
                Value : endDate,
                Label : 'Posting End Date',
            },
            {
                $Type : 'UI.DataField',
                Value : postingDescription,
                Label : 'Posting Description',
            },
            {
                $Type : 'UI.DataField',
                Value : qualificationsSummary,
                Label : 'Qualifications',
            },
        ],
    },
);


// ─────────────────────────────────────────────────────────────────────────────
// POSTINGS — Field Labels & Value Helps
// ─────────────────────────────────────────────────────────────────────────────

annotate service.Postings with {
    status @(
        Common.Label : 'Status',
        Common.ValueListWithFixedValues : true,
    )
};

annotate service.Postings with {
    jobCode @(
        Common.Label : 'Job',
        Common.Text : jobCode.description,
        Common.TextArrangement : #TextOnly,
        Common.ValueList : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'JobCodes',
            Parameters     : [
                {
                    $Type             : 'Common.ValueListParameterInOut',
                    LocalDataProperty : jobCode_code,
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

annotate service.Positions with {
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
        Common.Label : 'Headquarter',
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
        },
        Common.ValueListWithFixedValues : true,
    );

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
        },
        Common.ValueListWithFixedValues : true,
    );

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
        },
        Common.ValueListWithFixedValues : true,
    );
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

annotate service.JobCodes with {
    code @(
        Common.Text                    : description,
        Common.Text.@UI.TextArrangement : #TextOnly,
    )
};


// ─────────────────────────────────────────────────────────────────────────────
// BIDS — Table Columns (Bid History tab)
// ─────────────────────────────────────────────────────────────────────────────

annotate service.Bids with @(
    UI.LineItem : [
        {
            $Type : 'UI.DataField',
            Value : bidEventId,
            Label : 'Bid Event ID',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '9rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : posting.postingId,
            Label : 'Posting ID',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '7rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : posting.requisition.bidCode,
            Label : 'Bid Code',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '6rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : requisitionStatus,
            Label : 'Requisition Status',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '9rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : posting.jobCode.description,
            Label : 'Job Title',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '11rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : posting.requisition.primaryPosition.headquarter.name,
            Label : 'Headquarters',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '10rem' },
        },
        {
            $Type : 'UI.DataField',
            Value : submissionDateTime,
            Label : 'Submitted At',
            ![@UI.Importance] : #High,
            ![@HTML5.CssDefaults] : { width : '10rem' },
            ![@UI.Hidden],
        },
    ]
);


annotate service.Bids with @(
    UI.HeaderInfo : {
        TypeName       : 'Bid History',
        TypeNamePlural : 'Bid History',
        Title          : {
            $Type : 'UI.DataField',
            Value : bidEventId,
        },
        Description    : {
            $Type : 'UI.DataField',
            Value : requisitionStatus,
        },
    },
    UI.Facets : [
        {
            $Type  : 'UI.ReferenceFacet',
            ID     : 'BidDetailFacet',
            Label  : 'Bid Details',
            Target : '@UI.FieldGroup#BidDetails',
        },
        {
            $Type  : 'UI.ReferenceFacet',
            ID     : 'BidResumeFacet',
            Label  : 'Attached Resume',
            Target : '@UI.FieldGroup#BidResume',
        },
    ],
    UI.FieldGroup #BidDetails : {
        Data : [
            {
                $Type : 'UI.DataField',
                Value : requisitionStatus,
                Label : 'Requisition Status',
            },
            {
                $Type : 'UI.DataField',
                Value : posting.postingId,
                Label : 'Posting ID',
            },
            {
                $Type : 'UI.DataField',
                Value : posting.requisition.bidCode,
                Label : 'Bid Code',
            },
            {
                $Type : 'UI.DataField',
                Value : posting.jobCode.description,
                Label : 'Job Title',
            },
            {
                $Type : 'UI.DataField',
                Value : posting.requisition.primaryPosition.headquarter.name,
                Label : 'Headquarters Name',
            },
            {
                $Type : 'UI.DataField',
                Value : posting.requisition.primaryPosition.union.description,
                Label : 'Union',
            },
            {
                $Type : 'UI.DataField',
                Value : posting.requisition.primaryPosition.fullTimePartTime,
                Label : 'FT/PT',
            },
            {
                $Type : 'UI.DataField',
                Value : posting.requisition.primaryPosition.workSchedule,
                Label : 'Work Schedule',
            },
            {
                $Type : 'UI.DataField',
                Value : posting.beginDate,
                Label : 'Posting Start Date',
            },
            {
                $Type : 'UI.DataField',
                Value : posting.endDate,
                Label : 'Posting End Date',
            },
            {
                $Type : 'UI.DataField',
                Value : posting.postingDescription,
                Label : 'Posting Description',
            },
            {
                $Type : 'UI.DataField',
                Value : posting.qualificationsSummary,
                Label : 'Qualifications',
            },
        ],
    },
    UI.FieldGroup #BidResume : {
        Data : [
            {
                $Type : 'UI.DataFieldWithUrl',
                Value : resume.fileName,
                Url   : resume.storagePath,
                Label : 'Resume',
            },
        ],
    },
);

annotate service.Bids with {
    disposition        @Common.Label : 'Disposition';
    requisitionStatus  @Common.Label : 'Requisition Status';
    bidPriority        @Common.Label : 'Priority Code';
    priorityStatus     @Common.Label : 'Priority Status';
    priorityAssignedAt @Common.Label : 'Priority Assigned At';
    bidEventId         @Common.Label : 'Bid Event ID';
    submissionDateTime @Common.Label : 'Submitted At';
    createdAt          @UI.Hidden;
    modifiedAt         @UI.Hidden;
    createdBy          @UI.Hidden;
    modifiedBy         @UI.Hidden;
};

annotate service.Postings with {
    postingOpenDateTime  @Common.Label : 'Posting Start';
    postingCloseDateTime @Common.Label : 'Posting End';
    createdAt            @UI.Hidden;
    modifiedAt           @UI.Hidden;
    createdBy            @UI.Hidden;
    modifiedBy           @UI.Hidden;
};


annotate service.Postings with @(
    Capabilities.DeleteRestrictions : { Deletable : false }
);

annotate service.Bids with @(
    Capabilities.DeleteRestrictions : { Deletable : false }
);
