'use strict';

sap.ui.define([
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/UnsavedChangesGuard"
], function (MessageToast, MessageBox, UnsavedChangesGuard) {
    "use strict";

    function getView(oHandlerContext, oArgument) {
        if (oHandlerContext && oHandlerContext._view) return oHandlerContext._view;
        if (oHandlerContext && typeof oHandlerContext.getView === "function") return oHandlerContext.getView();
        if (oHandlerContext && oHandlerContext.base && typeof oHandlerContext.base.getView === "function") return oHandlerContext.base.getView();
        if (oArgument && typeof oArgument.getSource === "function") {
            var oCurrent = oArgument.getSource();
            while (oCurrent) {
                if (oCurrent.isA && oCurrent.isA("sap.ui.core.mvc.View")) return oCurrent;
                oCurrent = oCurrent.getParent && oCurrent.getParent();
            }
        }
        return null;
    }

    function getRequisitionContext(oView, oArgument) {
        if (oArgument && typeof oArgument.getPath === "function" && /^\/Requisitions\(/.test(oArgument.getPath())) return oArgument;
        var oContext = oView && oView.getBindingContext && oView.getBindingContext();
        return oContext && typeof oContext.getPath === "function" && /^\/Requisitions\(/.test(oContext.getPath()) ? oContext : null;
    }

    function getPageState(oView) {
        return oView && oView.getModel("requisitionPageState");
    }

    function applyEditState(oView, oContext, bEditMode) {
        if (!oView || !oContext) return;
        var sStatus = oContext.getProperty("status");
        var sApprovalStatus = oContext.getProperty("approvalStatus");
        var oStatusState = oView.getModel("requisitionStatusMaintenance");
        var bStatusOverrideAllowed = Boolean(oStatusState && oStatusState.getProperty("/overrideAllowed"));
        var oAwardState = oView.getModel("requisitionAwardMaintenance");
        var bHasActiveAward = Boolean(oAwardState && oAwardState.getProperty("/hasActiveAward"));
        var bApproved = sApprovalStatus === "Approved";
        var bOpenApproved = sStatus === "Open" && bApproved;
        var bNoActivePosting = Number(oContext.getProperty("activePostingsCount") || 0) === 0;
        var bCanEdit = sStatus !== "Draft" && sStatus !== "Cancelled" && bApproved && (bOpenApproved || bStatusOverrideAllowed || bNoActivePosting);
        var bEffectiveEditMode = bCanEdit && Boolean(bEditMode);
        // Allow editing Requisition Details fields (including Bid Code) when no active posting
        var bDraftEditMode = bEffectiveEditMode && bNoActivePosting;

        var oModel = getPageState(oView);
        if (!oModel) return;
        oModel.setProperty("/canEdit", bCanEdit);
        oModel.setProperty("/editMode", bEffectiveEditMode);
        oModel.setProperty("/draftEditMode", bDraftEditMode);
        oModel.setProperty("/bidCodeOnlyEditMode", false);
        oModel.setProperty("/bidCodeEditable", bDraftEditMode);
        oModel.setProperty("/statusOverrideEditable", bEffectiveEditMode && bStatusOverrideAllowed);
        oModel.setProperty("/awardDetailsEditable", bDraftEditMode);
    }

    async function loadStatusReasons(oView, sStatusCode) {
        var oStatusState = oView && oView.getModel("requisitionStatusMaintenance");
        var iStatusCode = Number(sStatusCode);
        if (!oStatusState || !Number.isFinite(iStatusCode)) {
            if (oStatusState) oStatusState.setProperty("/reasonItems", []);
            return;
        }
        var aMappings = oStatusState.getProperty("/allowedMappings") || [];
        var mReasons = {};
        aMappings.filter(function (oRow) { return Number(oRow.ReqStat) === iStatusCode; }).forEach(function (oRow) {
            var sKey = String(oRow.ReqStatReas || "");
            if (!sKey || mReasons[sKey]) return;
            mReasons[sKey] = { ReqStat: Number(oRow.ReqStat), ReqStatReas: sKey, ReqStatReasDesc: oRow.ReqStatReasDesc || "" };
        });
        var oContext = oView.getBindingContext && oView.getBindingContext();
        var sCurrentReason = oContext && String(oContext.getProperty("requisitionStatusReasonCode") || "").trim();
        if (sCurrentReason && !mReasons[sCurrentReason] && Number(oContext.getProperty("requisitionStatusCode")) === iStatusCode) {
            // Edit can be pressed while the asynchronous Award mapping catalog is
            // still finishing its first load. Preserve the persisted reason as an
            // item so the ComboBox never renders a blank selected value.
            mReasons[sCurrentReason] = {
                ReqStat: iStatusCode,
                ReqStatReas: sCurrentReason,
                ReqStatReasDesc: oContext.getProperty("requisitionStatusReasonDescription") || ""
            };
        }
        var aItems = Object.keys(mReasons).map(function (sKey) { return mReasons[sKey]; });
        aItems.sort(function (a, b) {
            return String(a.ReqStatReas || "").localeCompare(String(b.ReqStatReas || ""), undefined, { numeric: true });
        });
        oStatusState.setProperty("/reasonItems", aItems);
    }

    async function restoreRequisitionValues(oView, oContext) {
        if (!oView || !oContext) return;
        var oReasonCombo = oView.byId("SearchComboReasonForVacancy");
        var oWorkSchedule = oView.byId("SearchInputWorkSchedule");
        var oBidCode = oView.byId("SearchInputBidCode");

        if (oReasonCombo) oReasonCombo.setSelectedKey(oContext.getProperty("reasonForVacancy_code") || "");
        if (oWorkSchedule) oWorkSchedule.setValue(oContext.getProperty("workSchedule") || "");
        if (oBidCode) oBidCode.setSelectedKey(oContext.getProperty("bidCode") || "");

        var oStatusState = oView.getModel("requisitionStatusMaintenance");
        if (oStatusState) {
            oStatusState.setProperty("/statusCode", String(oContext.getProperty("requisitionStatusCode") || ""));
            oStatusState.setProperty("/statusReasonCode", String(oContext.getProperty("requisitionStatusReasonCode") || ""));
            oStatusState.setProperty("/awardDispositionStatus", String(oContext.getProperty("awardDispositionStatus") || ""));
            await loadStatusReasons(oView, oContext.getProperty("requisitionStatusCode"));
            oStatusState.setProperty("/filteredAwardDispositionItems", oStatusState.getProperty("/awardDispositionItems") || []);
        }
        var oAwardState = oView.getModel("requisitionAwardMaintenance");
        if (oAwardState) {
            oAwardState.setProperty("/contractSection", String(oAwardState.getProperty("/originalContractSection") || oContext.getProperty("contractSection") || ""));
            oAwardState.setProperty("/howFilled", String(oAwardState.getProperty("/originalHowFilled") || (oContext.getProperty("howFilled") == null ? "" : oContext.getProperty("howFilled"))));
            oAwardState.setProperty("/otherAgreement", String(oAwardState.getProperty("/originalOtherAgreement") || oContext.getProperty("otherAgreement") || ""));
        }

        // Reload additional locations
        var sRequisitionId = oContext.getProperty("ID");
        var oMultiCombo = oView.byId("SearchMultiComboLocations");
        if (oMultiCombo && sRequisitionId) {
            var oListBinding;
            try {
                oListBinding = oView.getModel().bindList(
                    "/RequisitionFlexibleLocations", null, null,
                    [new Filter("requisition_ID", FilterOperator.EQ, sRequisitionId)],
                    { $select: "location_code" }
                );
                var aContexts = await oListBinding.requestContexts(0, 100);
                oMultiCombo.setSelectedKeys(
                    aContexts.map(function (oCtx) { return oCtx.getProperty("location_code"); }).filter(Boolean).slice(0, 5)
                );
            } finally {
                if (oListBinding && typeof oListBinding.destroy === "function") oListBinding.destroy();
            }
        }
    }

    return {
        onPressEdit: async function (oContextOrEvent) {
            var oView = getView(this, oContextOrEvent);
            var oContext = getRequisitionContext(oView, oContextOrEvent);
            if (!oView || !oContext) return;
            var oStatusState = oView.getModel("requisitionStatusMaintenance");
            var bOverrideAllowed = Boolean(oStatusState && oStatusState.getProperty("/overrideAllowed"));
            var sStatus = oContext.getProperty("status");
            var bOpenApproved = sStatus === "Open" && oContext.getProperty("approvalStatus") === "Approved";
            if (sStatus === "Draft" || sStatus === "Cancelled") return;
            if (!bOpenApproved && !(oContext.getProperty("approvalStatus") === "Approved" && bOverrideAllowed)) return;

            var bHasActivePosting = Number(oContext.getProperty("activePostingsCount") || 0) > 0;
            if (bHasActivePosting) {
                MessageBox.error("Cannot edit requisition details when there is an active posting.");
                return;
            }

            await loadStatusReasons(oView, oContext.getProperty("requisitionStatusCode"));
            applyEditState(oView, oContext, true);
            UnsavedChangesGuard.activate("requisition-edit", "Requisition");
        },

        onPressCancelEdit: async function (oContextOrEvent) {
            var oView = getView(this, oContextOrEvent);
            var oContext = getRequisitionContext(oView, oContextOrEvent);
            if (!oView) return;
            if (oContext) await restoreRequisitionValues(oView, oContext);
            applyEditState(oView, oContext, false);
            UnsavedChangesGuard.deactivate("requisition-edit");
        },

        onPressRefresh: async function (oContextOrEvent) {
            var oView = getView(this, oContextOrEvent);
            var oContext = getRequisitionContext(oView, oContextOrEvent);
            if (!oView || !oContext) return;

            var oPageState = getPageState(oView);
            if (oPageState && oPageState.getProperty("/editMode")) {
                MessageToast.show("Finish or cancel Requisition editing before refreshing.");
                return;
            }

            oView.setBusy(true);
            try {
                if (typeof oContext.requestRefresh === "function") {
                    await oContext.requestRefresh();
                }
                var oStatusState = oView.getModel("requisitionStatusMaintenance");
                if (oStatusState) {
                    oStatusState.setProperty("/overrideAllowed",
                        (String(oContext.getProperty("awardDispositionSelectable") || "").trim().toUpperCase() === "Y" || Boolean(oContext.getProperty("allBiddersFinal"))));
                }
                await restoreRequisitionValues(oView, oContext);
                applyEditState(oView, oContext, false);
                if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
                    window.dispatchEvent(new CustomEvent("bidconnect:requisition-data-changed", {
                        detail: { requisitionKey: oContext.getProperty("ID") || "" }
                    }));
                }
                MessageToast.show("Requisition refreshed.");
            } catch (oError) {
                console.error("[RequisitionEditActions] Refresh error:", oError);
                MessageToast.show("Unable to refresh the Requisition.");
            } finally {
                oView.setBusy(false);
            }
        }
    };
});
