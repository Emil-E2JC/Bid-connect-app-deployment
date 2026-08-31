sap.ui.define([
    "sap/ui/core/mvc/ControllerExtension",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/model/json/JSONModel",
    "sap/ui/core/Element",
    "htr/e0006/bidconnect/positionsummary/ext/util/UnsavedChangesGuard"
], function (ControllerExtension, Filter, FilterOperator, JSONModel, Element, UnsavedChangesGuard) {
    "use strict";

    return ControllerExtension.extend("htr.e0006.bidconnect.positionsummary.ext.controller.RequisionObjectPage", {
        override: {
            routing: {
                onBeforeNavigation: function () {
                    return UnsavedChangesGuard.beforeNavigation();
                }
            },

            onInit: function () {
                var oView = this.base.getView();
                if (!oView.getModel("leaderReview")) {
                    oView.setModel(new JSONModel({
                        loading: false,
                        items: []
                    }), "leaderReview");
                }
                if (!oView.getModel("leaderReviewUi")) {
                    oView.setModel(new JSONModel({
                        massMode: false,
                        selectedCount: 0
                    }), "leaderReviewUi");
                }

                var oRouter = this.base.getAppComponent().getRouter();
                oRouter.getRoute("RequisitionsObjectPage").attachPatternMatched(this._onRouteMatched, this);
            },

            onPageReady: function () {
                this._loadAdditionalLocations();
                this._loadBidCodeEligibility();
                this._syncRequisitionViewMode();
                this._loadLeaderReviewBids();
                this._emphasizeFooterActions();
            }
        },

        _onRouteMatched: function () {
            var oLeaderReviewUi = this.base.getView().getModel("leaderReviewUi");
            if (oLeaderReviewUi) {
                oLeaderReviewUi.setData({ massMode: false, selectedCount: 0 });
            }
            this._loadAdditionalLocations();
            this._loadBidCodeEligibility();
            this._syncRequisitionViewMode();
            this._loadLeaderReviewBids();
        },

        _syncRequisitionViewMode: async function () {
            try {
                var oView = this.base.getView();
                var oContext = oView.getBindingContext();
                var oViewModel = oView.getModel("requisitionView");
                if (!oContext || !oViewModel) {
                    return;
                }

                var sStatus = oContext.getProperty("status");
                if (!sStatus && typeof oContext.requestProperty === "function") {
                    sStatus = await oContext.requestProperty("status");
                }

                var bDraft = String(sStatus || "").toUpperCase() === "DRAFT";
                var bOpenNewDraftInEdit = bDraft && oViewModel.getProperty("/openNewDraftInEdit") === true;

                oViewModel.setProperty("/canEdit", bDraft);
                oViewModel.setProperty("/isEditing", bOpenNewDraftInEdit);
                oViewModel.setProperty("/openNewDraftInEdit", false);

                if (bOpenNewDraftInEdit) {
                    UnsavedChangesGuard.activate("requisition-create", "Requisition");
                } else {
                    UnsavedChangesGuard.deactivate("requisition-create");
                }
            } catch (oError) {
                console.warn("[RequisitionObjectPage] Unable to synchronize Requisition view mode:", oError);
            }
        },


        _loadBidCodeEligibility: async function () {
            var oView = this.base.getView();
            var oContext = oView.getBindingContext();
            var oEligibility = this.base.getAppComponent().getModel("bidCodeEligibility");
            if (!oEligibility) {
                return;
            }

            oEligibility.setProperty("/loading", true);
            try {
                if (!oContext || !/^\/Requisitions\(/.test(oContext.getPath())) {
                    oEligibility.setData({ loading: false, items: [], suggestedBidCode: "", candidateCount: 0, returnedCount: 0, matchLevel: "NONE", message: "", hasCandidates: false });
                    return;
                }

                var oOperation = oView.getModel().bindContext(
                    oContext.getPath() + "/htr.e0006.bidconnect.leader.LeaderService.getEligibleBidCodes(...)"
                );
                await oOperation.execute();
                var oResult = oOperation.getBoundContext().getObject() || {};
                var aItems = [];
                try {
                    aItems = JSON.parse(oResult.candidatesJson || "[]");
                } catch (oParseError) {
                    console.warn("[RequisitionObjectPage] Unable to parse Bid Code candidates:", oParseError);
                }

                oEligibility.setData({
                    loading: false,
                    items: aItems,
                    suggestedBidCode: oResult.suggestedBidCode || "",
                    candidateCount: Number(oResult.candidateCount || 0),
                    returnedCount: Number(oResult.returnedCount || aItems.length),
                    matchLevel: oResult.matchLevel || "NONE",
                    message: oResult.message || "",
                    hasCandidates: aItems.length > 0
                });

                var sCurrentBidCode = oContext.getProperty("bidCode") || "";
                var oBidCode = oView.byId("InputBidCode");
                if (oBidCode) {
                    oBidCode.setSelectedKey(sCurrentBidCode || oResult.suggestedBidCode || "");
                }
            } catch (oError) {
                console.warn("[RequisitionObjectPage] Unable to load related Bid Codes:", oError);
                oEligibility.setData({
                    loading: false,
                    items: [],
                    suggestedBidCode: "",
                    candidateCount: 0,
                    returnedCount: 0,
                    matchLevel: "NONE",
                    message: "Related Bid Codes could not be loaded. Refresh the Requisition and try again.",
                    hasCandidates: false
                });
            }
        },

        _emphasizeFooterActions: function () {
            var sViewId = this.base.getView().getId();
            var oSubmit = Element.getElementById(sViewId + "--fe::FooterBar::CustomAction::Submit");
            if (oSubmit && oSubmit.setType) {
                oSubmit.setType("Emphasized");
            }
            var oCancel = Element.getElementById(sViewId + "--fe::FooterBar::CustomAction::Cancel");
            if (oCancel && oCancel.setType) {
                oCancel.setType("Reject");
            }
        },

        /**
         * Loads the limited Hiring Leader review list for the current Requisition.
         *
         * Do not rely on a filter being injected into the Fiori elements macro table
         * after the table has been created. The OData V4 list binding is created here
         * with the Requisition filter from the outset, which guarantees that the
         * server-side LeaderReviewBids handler receives requisition_ID. The returned
         * limited data is copied into a named JSON model consumed by the lightweight
         * review table in the Requisition Details section.
         */
        _loadLeaderReviewBids: async function () {
            var oView = this.base.getView();
            var oLeaderReview = oView.getModel("leaderReview");
            if (!oLeaderReview) {
                return;
            }

            oLeaderReview.setProperty("/loading", true);
            var oLeaderReviewUi = oView.getModel("leaderReviewUi");
            if (oLeaderReviewUi) {
                oLeaderReviewUi.setProperty("/selectedCount", 0);
            }
            try {
                var oContext = oView.getBindingContext();
                if (!oContext) {
                    oLeaderReview.setData({ loading: false, items: [] });
                    return;
                }

                var sApprovalStatus = oContext.getProperty("approvalStatus");
                if (!sApprovalStatus && typeof oContext.requestProperty === "function") {
                    sApprovalStatus = await oContext.requestProperty("approvalStatus");
                }

                // The Leader review section is a post-approval collaboration surface.
                if (String(sApprovalStatus || "").toUpperCase() !== "APPROVED") {
                    oLeaderReview.setData({ loading: false, items: [] });
                    return;
                }

                var sRequisitionId = oContext.getProperty("ID");
                if (!sRequisitionId && typeof oContext.requestProperty === "function") {
                    sRequisitionId = await oContext.requestProperty("ID");
                }
                if (!sRequisitionId) {
                    oLeaderReview.setData({ loading: false, items: [] });
                    return;
                }

                var oListBinding = oView.getModel().bindList(
                    "/LeaderReviewBids",
                    null,
                    null,
                    [new Filter("requisition_ID", FilterOperator.EQ, sRequisitionId)],
                    {
                        $select: [
                            "ID", "requisition_ID", "postingId", "bidderName", "employeeId",
                            "jobTitle", "headquarters",
                            "submissionDateTime", "resumeFileName", "resumeUrl", "leaderFeedback"
                        ].join(",")
                    }
                );

                try {
                    var aContexts = await oListBinding.requestContexts(0, 200);
                    var aItems = aContexts.map(function (oBidContext) {
                        return Object.assign({}, oBidContext.getObject());
                    });
                    oLeaderReview.setData({ loading: false, items: aItems });
                } finally {
                    if (typeof oListBinding.destroy === "function") {
                        oListBinding.destroy();
                    }
                }
            } catch (oError) {
                console.warn("[RequisitionObjectPage] Unable to load Leader Review Bids:", oError);
                oLeaderReview.setData({ loading: false, items: [] });
            }
        },

        /**
         * Loads the persisted flexible locations for the current requisition
         * and sets them on the MultiComboBox. Uses view.byId() — no registry scan.
         */
        _loadAdditionalLocations: async function () {
            try {
                var oView = this.base.getView();
                var oContext = oView.getBindingContext();
                if (!oContext) {
                    return;
                }

                var sRequisitionId = oContext.getProperty("ID");
                if (!sRequisitionId && typeof oContext.requestProperty === "function") {
                    sRequisitionId = await oContext.requestProperty("ID");
                }
                if (!sRequisitionId) {
                    return;
                }

                var oMultiCombo = oView.byId("MultiComboLocations");
                if (!oMultiCombo) {
                    return;
                }

                var oModel = oView.getModel();
                var oListBinding = oModel.bindList(
                    "/RequisitionFlexibleLocations",
                    null,
                    null,
                    [new Filter("requisition_ID", FilterOperator.EQ, sRequisitionId)],
                    { $select: "location_code" }
                );
                var aContexts = await oListBinding.requestContexts(0, 100);
                var aLocationCodes = aContexts
                    .map(function (oLocationContext) {
                        return oLocationContext.getProperty("location_code");
                    })
                    .filter(Boolean)
                    .slice(0, 5);

                oMultiCombo.setSelectedKeys(aLocationCodes);
                if (typeof oListBinding.destroy === "function") {
                    oListBinding.destroy();
                }
            } catch (oError) {
                console.warn("[RequisitionObjectPage] Unable to load Additional Locations:", oError);
            }
        }
    });
});
