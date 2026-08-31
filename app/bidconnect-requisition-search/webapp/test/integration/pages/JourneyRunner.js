sap.ui.define([
    "sap/fe/test/JourneyRunner",
	"htr/e0006/bidconnect/requisitionsearch/test/integration/pages/RequisitionsMain.gen"
], function (JourneyRunner, RequisitionsMainGenerated) {
    'use strict';

    const runner = new JourneyRunner({
        launchUrl: sap.ui.require.toUrl('htr/e0006/bidconnect/requisitionsearch') + '/test/flp.html#app-preview',
        pages: {
			onTheRequisitionsMainGenerated: RequisitionsMainGenerated
        },
        async: true
    });

    return runner;
});

