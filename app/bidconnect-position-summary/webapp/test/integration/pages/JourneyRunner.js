sap.ui.define([
    "sap/fe/test/JourneyRunner",
	"htr/e0006/bidconnect/positionsummary/test/integration/pages/EligiblePositionsMain.gen"
], function (JourneyRunner, EligiblePositionsMainGenerated) {
    'use strict';

    const runner = new JourneyRunner({
        launchUrl: sap.ui.require.toUrl('htr/e0006/bidconnect/positionsummary') + '/test/flp.html#app-preview',
        pages: {
			onTheEligiblePositionsMainGenerated: EligiblePositionsMainGenerated
        },
        async: true
    });

    return runner;
});

