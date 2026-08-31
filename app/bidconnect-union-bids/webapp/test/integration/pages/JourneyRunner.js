sap.ui.define([
    "sap/fe/test/JourneyRunner",
	"htr/e0006/bidconnect/candidate/test/integration/pages/PostingsMain.gen"
], function (JourneyRunner, PostingsMainGenerated) {
    'use strict';

    var runner = new JourneyRunner({
        launchUrl: sap.ui.require.toUrl('htr/e0006/bidconnect/candidate') + '/test/flp.html#app-preview',
        pages: {
			onThePostingsMainGenerated: PostingsMainGenerated
        },
        async: true
    });

    return runner;
});

