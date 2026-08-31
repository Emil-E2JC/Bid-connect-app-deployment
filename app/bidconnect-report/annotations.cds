using htr.e0006.bidconnect.report.ReportService as service from '../../srv/ReportService';

// ─── Field Labels ────────────────────────────────────────────────────────────

annotate service.AwardsReport with {
  union                @Common.Label: 'Union';
  unionDescription     @Common.Label: 'Union Name';
  dateFrom             @Common.Label: 'From Date';
  dateTo               @Common.Label: 'To Date';
  awardDispositionDate @Common.Label: 'Disposition Date';
  awardDispositionCode @Common.Label: 'Disposition Code';
  awardDispositionDesc @Common.Label: 'Disposition';
  employeeName         @Common.Label: 'Employee Name';
  employeeId           @Common.Label: 'Employee ID';
  positionTitle        @Common.Label: 'Position Title';
  requisitionId        @Common.Label: 'Req #';
  headquarters         @Common.Label: 'Headquarters';
  bidCode              @Common.Label: 'Bid Code';
  contractSection      @Common.Label: 'Contract Section';
  howFilled            @Common.Label: 'How Filled';
  reportDate           @Common.Label: 'Report Date';
};

annotate service.WithdrawnReport with {
  union            @Common.Label: 'Union';
  unionDescription @Common.Label: 'Union Name';
  dateFrom         @Common.Label: 'From Date';
  dateTo           @Common.Label: 'To Date';
  actionDate       @Common.Label: 'Action Date';
  employeeName     @Common.Label: 'Employee Name';
  employeeId       @Common.Label: 'Employee ID';
  positionTitle    @Common.Label: 'Position Title';
  requisitionId    @Common.Label: 'Req #';
  headquarters     @Common.Label: 'Headquarters';
  bidCode          @Common.Label: 'Bid Code';
  disposition      @Common.Label: 'Disposition';
};

annotate service.NoQualBidderReport with {
  union                @Common.Label: 'Union';
  unionDescription     @Common.Label: 'Union Name';
  dateFrom             @Common.Label: 'From Date';
  dateTo               @Common.Label: 'To Date';
  awardDispositionDate @Common.Label: 'Disposition Date';
  employeeName         @Common.Label: 'Employee Name';
  employeeId           @Common.Label: 'Employee ID';
  positionTitle        @Common.Label: 'Position Title';
  requisitionId        @Common.Label: 'Req #';
  headquarters         @Common.Label: 'Headquarters';
  bidCode              @Common.Label: 'Bid Code';
  contractSection      @Common.Label: 'Contract Section';
  howFilled            @Common.Label: 'How Filled';
  howFilledCode        @Common.Label: 'How Filled Code';
  priorityScenario     @Common.Label: 'Scenario';
};

annotate service.BypassReport with {
  union                 @Common.Label: 'Union';
  unionDescription      @Common.Label: 'Union Name';
  runDate               @Common.Label: 'Run Date';
  requisitionId         @Common.Label: 'Req #';
  requisitionStatusDate @Common.Label: 'Req Status Date';
  positionTitle         @Common.Label: 'Position Title';
  headquarters          @Common.Label: 'Headquarters';
  bidCode               @Common.Label: 'Bid Code';
  employeeName          @Common.Label: 'Employee Name';
  employeeId            @Common.Label: 'Employee ID';
  actionDate            @Common.Label: 'Action Date';
  actionReason          @Common.Label: 'Action Reason';
  bidPriority           @Common.Label: 'Bid Priority';
};

// ─── Value Lists (Union dropdown) ────────────────────────────────────────────

annotate service.AwardsReport with {
  union @(
    Common.ValueList : {
      $Type          : 'Common.ValueListType',
      CollectionPath : 'Unions',
      Parameters     : [
        { $Type: 'Common.ValueListParameterInOut', LocalDataProperty: union, ValueListProperty: 'code' },
        { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'description' }
      ]
    },
    Common.ValueListWithFixedValues : true
  );
};

annotate service.WithdrawnReport with {
  union @(
    Common.ValueList : {
      $Type          : 'Common.ValueListType',
      CollectionPath : 'Unions',
      Parameters     : [
        { $Type: 'Common.ValueListParameterInOut', LocalDataProperty: union, ValueListProperty: 'code' },
        { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'description' }
      ]
    },
    Common.ValueListWithFixedValues : true
  );
};

annotate service.NoQualBidderReport with {
  union @(
    Common.ValueList : {
      $Type          : 'Common.ValueListType',
      CollectionPath : 'Unions',
      Parameters     : [
        { $Type: 'Common.ValueListParameterInOut', LocalDataProperty: union, ValueListProperty: 'code' },
        { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'description' }
      ]
    },
    Common.ValueListWithFixedValues : true
  );
};

annotate service.BypassReport with {
  union @(
    Common.ValueList : {
      $Type          : 'Common.ValueListType',
      CollectionPath : 'Unions',
      Parameters     : [
        { $Type: 'Common.ValueListParameterInOut', LocalDataProperty: union, ValueListProperty: 'code' },
        { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'description' }
      ]
    },
    Common.ValueListWithFixedValues : true
  );
};

// ─── Awards Report ───────────────────────────────────────────────────────────

annotate service.AwardsReport with @UI: {
  LineItem: [
    { Value: employeeName,         Label: 'Employee' },
    { Value: employeeId,           Label: 'Employee ID' },
    { Value: unionDescription,     Label: 'Union' },
    { Value: positionTitle,        Label: 'Position' },
    { Value: requisitionId,        Label: 'Req #' },
    { Value: headquarters,         Label: 'Headquarters' },
    { Value: bidCode,              Label: 'Bid Code' },
    { Value: awardDispositionDesc, Label: 'Disposition' },
    { Value: contractSection,      Label: 'Contract Section' },
    { Value: howFilled,            Label: 'How Filled' }
  ],
  SelectionFields: [ union, dateFrom, dateTo ]
};

annotate service.AwardsReport with @Capabilities.FilterRestrictions.FilterExpressionRestrictions: [
  { Property: dateFrom, AllowedExpressions: 'SingleValue' },
  { Property: dateTo,   AllowedExpressions: 'SingleValue' }
];

// ─── Withdrawn Report ────────────────────────────────────────────────────────

annotate service.WithdrawnReport with @UI: {
  LineItem: [
    { Value: employeeName,     Label: 'Employee' },
    { Value: employeeId,       Label: 'Employee ID' },
    { Value: unionDescription, Label: 'Union' },
    { Value: positionTitle,    Label: 'Position' },
    { Value: requisitionId,    Label: 'Req #' },
    { Value: headquarters,     Label: 'Headquarters' },
    { Value: bidCode,          Label: 'Bid Code' },
    { Value: disposition,      Label: 'Disposition' }
  ],
  SelectionFields: [ union, dateFrom, dateTo ]
};

annotate service.WithdrawnReport with @Capabilities.FilterRestrictions.FilterExpressionRestrictions: [
  { Property: dateFrom, AllowedExpressions: 'SingleValue' },
  { Property: dateTo,   AllowedExpressions: 'SingleValue' }
];

// ─── No Qual Bidder Report ───────────────────────────────────────────────────

annotate service.NoQualBidderReport with @UI: {
  LineItem: [
    { Value: employeeName,         Label: 'Employee' },
    { Value: employeeId,           Label: 'Employee ID' },
    { Value: unionDescription,     Label: 'Union' },
    { Value: positionTitle,        Label: 'Position' },
    { Value: requisitionId,        Label: 'Req #' },
    { Value: headquarters,         Label: 'Headquarters' },
    { Value: bidCode,              Label: 'Bid Code' },
    { Value: contractSection,      Label: 'Contract Section' },
    { Value: howFilled,            Label: 'How Filled' },
    { Value: priorityScenario,     Label: 'Scenario' }
  ],
  SelectionFields: [ union, dateFrom, dateTo ]
};

annotate service.NoQualBidderReport with @Capabilities.FilterRestrictions.FilterExpressionRestrictions: [
  { Property: dateFrom, AllowedExpressions: 'SingleValue' },
  { Property: dateTo,   AllowedExpressions: 'SingleValue' }
];

// ─── Bypass Report ───────────────────────────────────────────────────────────

annotate service.BypassReport with @UI: {
  LineItem: [
    { Value: employeeName,          Label: 'Employee' },
    { Value: employeeId,            Label: 'Employee ID' },
    { Value: unionDescription,      Label: 'Union' },
    { Value: requisitionId,         Label: 'Req #' },
    { Value: positionTitle,         Label: 'Position' },
    { Value: headquarters,          Label: 'Headquarters' },
    { Value: bidCode,               Label: 'Bid Code' },
    { Value: actionReason,          Label: 'Action Reason' },
    { Value: bidPriority,           Label: 'Bid Priority' }
  ],
  SelectionFields: [ union, runDate ]
};

annotate service.BypassReport with @Capabilities.FilterRestrictions: {
  FilterExpressionRestrictions: [
    { Property: runDate, AllowedExpressions: 'SingleValue' }
  ],
  RequiredProperties: [ runDate ]
};
