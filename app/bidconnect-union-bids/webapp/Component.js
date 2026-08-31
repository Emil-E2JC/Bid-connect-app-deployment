sap.ui.define([
    "sap/base/i18n/Formatting",
    "sap/fe/core/AppComponent",
    "sap/ui/model/json/JSONModel",
    "htr/e0006/bidconnect/candidate/ext/util/UnsavedChangesGuard"
], function (Formatting, Component, JSONModel, UnsavedChangesGuard) {
    "use strict";

    function applyTimezoneAwareTimeFormatting() {
        var mFallbackPatterns = {
            short: "h:mm a z",
            medium: "h:mm:ss a z",
            long: "h:mm:ss a z",
            full: "h:mm:ss a z"
        };

        Object.keys(mFallbackPatterns).forEach(function (sStyle) {
            var sPattern = Formatting.getTimePattern(sStyle);
            if (!sPattern) {
                Formatting.setTimePattern(sStyle, mFallbackPatterns[sStyle]);
                return;
            }
            if (!/[zZvVOXx]/.test(sPattern)) {
                Formatting.setTimePattern(sStyle, sPattern + " z");
            }
        });
    }

    var EMPTY_BIDDER_INSTRUCTIONS_HTML = "";

    return Component.extend("htr.e0006.bidconnect.candidate.Component", {
        metadata: {
            manifest: "json"
        },

        init: function () {
            applyTimezoneAwareTimeFormatting();
            UnsavedChangesGuard.initialize();
            Component.prototype.init.apply(this, arguments);

            var oCandidateUiModel = new JSONModel({
                bidEditMode: false,
                bidStateLoaded: false,
                hasExistingBid: false,
                currentUserBidId: "",
                currentUserBidDisposition: "",
                existingBidMessage: "",
                existingResumeFileName: "",
                resumeDownloadUrl: "",
                aRightsClaimed: false,
                bidderInstructionsHtml: EMPTY_BIDDER_INSTRUCTIONS_HTML
            });
            this.setModel(oCandidateUiModel, "candidateUi");

            this._loadBidderInstructions = async function () {
                var oModel = this.getModel();
                if (!oModel || typeof oModel.bindList !== "function") return;
                try {
                    var oBinding = oModel.bindList("/BidderInstructions", null, null, null, {
                        $select: "code,description,richText"
                    });
                    var aContexts = await oBinding.requestContexts(0, 100);
                    var aParts = (aContexts || []).map(function (oContext) {
                        // The RichText field is the sole source of candidate-facing
                        // instructions. Description is Admin metadata and must never
                        // leak into the candidate page as implicit content.
                        return String(oContext.getProperty("richText") || "").trim();
                    }).filter(Boolean);
                    oCandidateUiModel.setProperty("/bidderInstructionsHtml", aParts.join("\n"));
                } catch (oError) {
                    console.warn("[Union Bids] Configured bidder instructions could not be loaded.", oError);
                    oCandidateUiModel.setProperty("/bidderInstructionsHtml", EMPTY_BIDDER_INSTRUCTIONS_HTML);
                }
            }.bind(this);
            // TODO: work in progress — await or handle returned promise once instructions feature is complete
            this._loadBidderInstructions();

            var fnResetBidSession = function () {
                oCandidateUiModel.setData({
                    bidEditMode: false,
                    bidStateLoaded: false,
                    hasExistingBid: false,
                    currentUserBidId: "",
                    currentUserBidDisposition: "",
                    existingBidMessage: "",
                    existingResumeFileName: "",
                    aRightsClaimed: false,
                    bidderInstructionsHtml: oCandidateUiModel.getProperty("/bidderInstructionsHtml") || EMPTY_BIDDER_INSTRUCTIONS_HTML
                });
                UnsavedChangesGuard.deactivate("bid-submission");
            };

            var oRouter = this.getRouter();
            this._mGuardRouteHandlers = {
                PostingsObjectPage: fnResetBidSession,
                PostingsMain: fnResetBidSession,
                BidsObjectPage: fnResetBidSession
            };

            Object.keys(this._mGuardRouteHandlers).forEach(function (sRouteName) {
                var oRoute = oRouter.getRoute(sRouteName);
                if (oRoute) {
                    oRoute.attachPatternMatched(this._mGuardRouteHandlers[sRouteName]);
                }
            }.bind(this));
        },

        destroy: function () {
            var oRouter = this.getRouter && this.getRouter();
            if (oRouter && this._mGuardRouteHandlers) {
                Object.keys(this._mGuardRouteHandlers).forEach(function (sRouteName) {
                    var oRoute = oRouter.getRoute(sRouteName);
                    if (oRoute) {
                        oRoute.detachPatternMatched(this._mGuardRouteHandlers[sRouteName]);
                    }
                }.bind(this));
            }
            UnsavedChangesGuard.destroy();
            Component.prototype.destroy.apply(this, arguments);
        }
    });
});
