sap.ui.define([
    "sap/ui/core/mvc/ControllerExtension",
    "sap/ui/core/Element",
    "htr/e0006/bidconnect/candidate/ext/util/UnsavedChangesGuard"
], function (ControllerExtension, Element, UnsavedChangesGuard) {
    "use strict";

    return ControllerExtension.extend("htr.e0006.bidconnect.candidate.ext.controller.BidObjectPage", {
        override: {
            routing: {
                onBeforeNavigation: function () {
                    return UnsavedChangesGuard.beforeNavigation();
                }
            },

            onPageReady: function () {
                this._bindPostingFooterState();
                this._loadCurrentUserBidState();
                this._emphasizeFooterActions();
            }
        },

        _getFooterAction: function (sActionId) {
            var sViewId = this.base.getView().getId();
            return Element.getElementById(sViewId + "--fe::FooterBar::CustomAction::" + sActionId);
        },

        _loadCurrentUserBidState: function () {
            var oView = this.base.getView();
            var oContext = oView.getBindingContext();
            var oUiModel = oView.getModel("candidateUi");
            if (!oContext || !oUiModel) {
                return;
            }

            Promise.all([
                oContext.requestProperty("currentUserBidStatus"),
                oContext.requestProperty("currentUserBidId"),
                oContext.requestProperty("currentUserBidDisposition")
            ]).then(function (aValues) {
                var sStatus = aValues[0] || "";
                var sDisposition = aValues[2] || "";
                var sBidId = aValues[1] || "";
                var bIsWithdrawn = String(sDisposition).toLowerCase() === "withdrawn";
                oUiModel.setProperty("/hasExistingBid", Boolean(sStatus) && !bIsWithdrawn);
                oUiModel.setProperty("/bidStateLoaded", true);
                oUiModel.setProperty("/currentUserBidId", sBidId);
                oUiModel.setProperty("/currentUserBidDisposition", sDisposition);
                oUiModel.setProperty("/existingResumeFileName", "");
                oUiModel.setProperty(
                    "/existingBidMessage",
                    bIsWithdrawn
                        ? ""
                        : (sStatus ? "You have already applied for this Posting. Use Withdraw Bid in the footer if you need to withdraw your existing Bid." : "")
                );

                // Load resume filename from the Bid entity
                if (sBidId && !bIsWithdrawn) {
                    var oModel = oView.getModel();
                    var oBidContext = oModel.bindContext("/Bids(" + sBidId + ")", null, { $expand: "resume($select=ID,fileName)" });
                    oBidContext.requestObject().then(function (oBidData) {
                        var oResume = oBidData && oBidData.resume;
                        var sFileName = (oResume && oResume.fileName) || (oBidData && oBidData.resumeFileName) || "";
                        var sAttachmentId = oResume && oResume.ID;
                        oUiModel.setProperty("/existingResumeFileName", sFileName);
                        if (sFileName && sAttachmentId) {
                            var sServiceUrl = oModel.getServiceUrl ? oModel.getServiceUrl() : (oModel.sServiceUrl || "/odata/v4/candidate/");
                            if (sServiceUrl.charAt(sServiceUrl.length - 1) !== "/") { sServiceUrl += "/"; }
                            oUiModel.setProperty("/resumeDownloadUrl", sServiceUrl + "ResumeAttachments(" + sAttachmentId + ")/content");
                        } else {
                            oUiModel.setProperty("/resumeDownloadUrl", "");
                        }
                    }).catch(function () { /* ignore */ });
                }
            }).catch(function (oError) {
                console.warn("[Union Bids] Unable to load current-user Bid state:", oError && oError.message);
                oUiModel.setProperty("/hasExistingBid", false);
                oUiModel.setProperty("/bidStateLoaded", true);
                oUiModel.setProperty("/currentUserBidId", "");
                oUiModel.setProperty("/currentUserBidDisposition", "");
                oUiModel.setProperty("/existingBidMessage", "");
                oUiModel.setProperty("/existingResumeFileName", "");
            });
        },

        _bindPostingFooterState: function () {
            var fnCanStartBid = function (bLoaded, bEditMode, bHasExistingBid) {
                return Boolean(bLoaded) && !bEditMode && !bHasExistingBid;
            };
            var fnHasExistingBid = function (bLoaded, bEditMode, bHasExistingBid) {
                return Boolean(bLoaded) && !bEditMode && Boolean(bHasExistingBid);
            };
            var fnCanWithdraw = function (bLoaded, bEditMode, bHasExistingBid, sBidId, sDisposition) {
                return Boolean(bLoaded) && !bEditMode && Boolean(bHasExistingBid) && Boolean(sBidId) &&
                    String(sDisposition || "").toLowerCase() !== "withdrawn";
            };
            var fnEditMode = function (bEditMode) {
                return Boolean(bEditMode);
            };

            ["interestPrompt", "interestedYes", "interestedNo"].forEach(function (sActionId) {
                var oAction = this._getFooterAction(sActionId);
                if (oAction) {
                    oAction.bindProperty("visible", {
                        parts: [
                            { path: "candidateUi>/bidStateLoaded" },
                            { path: "candidateUi>/bidEditMode" },
                            { path: "candidateUi>/hasExistingBid" }
                        ],
                        formatter: fnCanStartBid
                    });
                }
            }.bind(this));

            var oAppliedPrompt = this._getFooterAction("alreadyAppliedPrompt");
            if (oAppliedPrompt) {
                oAppliedPrompt.bindProperty("visible", {
                    parts: [
                        { path: "candidateUi>/bidStateLoaded" },
                        { path: "candidateUi>/bidEditMode" },
                        { path: "candidateUi>/hasExistingBid" }
                    ],
                    formatter: fnHasExistingBid
                });
            }

            var oWithdraw = this._getFooterAction("withdrawCurrentBid");
            if (oWithdraw) {
                oWithdraw.bindProperty("visible", {
                    parts: [
                        { path: "candidateUi>/bidStateLoaded" },
                        { path: "candidateUi>/bidEditMode" },
                        { path: "candidateUi>/hasExistingBid" },
                        { path: "candidateUi>/currentUserBidId" },
                        { path: "candidateUi>/currentUserBidDisposition" }
                    ],
                    formatter: fnCanWithdraw
                });
            }

            ["submitBid", "Back"].forEach(function (sActionId) {
                var oAction = this._getFooterAction(sActionId);
                if (oAction) {
                    oAction.bindProperty("visible", {
                        path: "candidateUi>/bidEditMode",
                        formatter: fnEditMode
                    });
                }
            }.bind(this));
        },

        _emphasizeFooterActions: function () {
            ["interestPrompt", "alreadyAppliedPrompt"].forEach(function (sActionId) {
                var oPrompt = this._getFooterAction(sActionId);
                if (oPrompt && oPrompt.addStyleClass) {
                    oPrompt.addStyleClass("candidateFooterPrompt");
                }
            }.bind(this));

            ["interestedYes", "submitBid", "withdrawCurrentBid"].forEach(function (sActionId) {
                var oAction = this._getFooterAction(sActionId);
                if (oAction && oAction.setType) {
                    oAction.setType("Emphasized");
                }
            }.bind(this));

            // Withdraw Bid on the Bid History Object Page keeps its existing emphasis.
            var sViewId = this.base.getView().getId();
            var oHistoryWithdraw = Element.getElementById(sViewId + "--fe::FooterBar::CustomAction::withdrawBidAction");
            if (oHistoryWithdraw && oHistoryWithdraw.setType) {
                oHistoryWithdraw.setType("Emphasized");
            }
        }
    });
});
