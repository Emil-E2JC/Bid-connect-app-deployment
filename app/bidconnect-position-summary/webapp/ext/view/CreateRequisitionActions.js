sap.ui.define([
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "htr/e0006/bidconnect/positionsummary/ext/util/UnsavedChangesGuard"
], function (MessageToast, MessageBox, UnsavedChangesGuard) {
    "use strict";

    var MAX_ADDITIONAL_LOCATIONS = 5;

    function _getText(oView, sKey, aArgs) {
        var oModel = oView && oView.getModel("i18n");
        var oBundle = oModel && oModel.getResourceBundle();
        return oBundle ? oBundle.getText(sKey, aArgs) : sKey;
    }

    function _getContextProperty(oContext, sProperty) {
        if (!oContext || typeof oContext.getProperty !== "function") {
            return "";
        }
        return oContext.getProperty(sProperty) || "";
    }

    /**
     * Collects the editable custom-section values using view.byId().
     */
    function _getFormData(oView, oContext) {
        oView.byId(oView.getId()+"--fe::CustomSubSection::RequisitionDetails--ComboReasonForVacancy")
        var oReasonCombo = oView.byId( oView.getId()+"--fe::CustomSubSection::RequisitionDetails--ComboReasonForVacancy");
        var oMultiCombo = oView.byId(oView.getId()+"--fe::CustomSubSection::RequisitionDetails--MultiComboLocations");
        var oWorkScheduleInput = oView.byId(oView.getId()+"--fe::CustomSubSection::RequisitionDetails--InputWorkSchedule");
        var oBidCodeInput = oView.byId(oView.getId()+"--fe::CustomSubSection::RequisitionDetails--InputBidCode");

        return {
            reasonForVacancy: oReasonCombo ? oReasonCombo.getSelectedKey() : "",
            postingDescription: _getContextProperty(oContext, "postingDescription"),
            desiredQualifications: _getContextProperty(oContext, "desiredQualifications"),
            flexibleLocationsCsv: oMultiCombo ? oMultiCombo.getSelectedKeys().join(",") : "",
            workSchedule: oWorkScheduleInput ? oWorkScheduleInput.getValue().trim() : "",
            bidCode: oBidCodeInput
                ? String(oBidCodeInput.getSelectedKey ? oBidCodeInput.getSelectedKey() : oBidCodeInput.getValue()).trim()
                : _getContextProperty(oContext, "bidCode")
        };
    }

    /**
     * Executes a bound action on the current Requisition context.
     */
    async function _executeAction(oView, oContext, sActionName, oParams) {
        var oModel = oView.getModel();
        var sActionPath = oContext.getPath() + "/htr.e0006.bidconnect.leader.LeaderService." + sActionName + "(...)";
        var oActionContext = oModel.bindContext(sActionPath);

        if (oParams) {
            Object.keys(oParams).forEach(function (sKey) {
                oActionContext.setParameter(sKey, oParams[sKey]);
            });
        }

        await oActionContext.execute();
        return oActionContext.getBoundContext().getObject();
    }


    function _notifyRequisitionDataChanged(oContext, sRequisitionKey) {
        if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
        window.dispatchEvent(new CustomEvent("bidconnect:requisition-data-changed", {
            detail: {
                requisitionKey: sRequisitionKey || _getContextProperty(oContext, "ID") || "",
                refreshResultList: true
            }
        }));
    }

    function _setEditMode(oView, bEditing) {
        var oViewModel = oView && oView.getModel ? oView.getModel("requisitionView") : null;
        if (oViewModel) {
            oViewModel.setProperty("/isEditing", Boolean(bEditing));
        }
        if (bEditing) {
            UnsavedChangesGuard.activate("requisition-create", _getText(oView, "unsavedChangesGuardRequisition"));
        } else {
            UnsavedChangesGuard.deactivate("requisition-create");
        }
    }

    return {
        /**
         * Enforces the UI limit for additional locations.
         */
        onAdditionalLocationSelectionChange: function (oEvent) {
            var oMultiCombo = oEvent.getSource();
            var bSelected = oEvent.getParameter("selected");
            var oChangedItem = oEvent.getParameter("changedItem");
            var aSelectedKeys = oMultiCombo.getSelectedKeys();

            if (bSelected && aSelectedKeys.length > MAX_ADDITIONAL_LOCATIONS) {
                var sChangedKey = oChangedItem && oChangedItem.getKey();
                oMultiCombo.setSelectedKeys(aSelectedKeys.filter(function (sKey) {
                    return sKey !== sChangedKey;
                }));
                MessageToast.show(_getText(this._view, "maxAdditionalLocations", [MAX_ADDITIONAL_LOCATIONS]));
            }
        },

        onPressEdit: function (oContextOrEvent) {
            var oView = this._view;
            var oContext = oContextOrEvent && typeof oContextOrEvent.getPath === "function"
                ? oContextOrEvent
                : (oView && oView.getBindingContext ? oView.getBindingContext() : null);
            var sStatus = _getContextProperty(oContext, "status");
            if (String(sStatus || "").toUpperCase() !== "DRAFT") {
                MessageBox.information(_getText(oView, "onlyDraftEditable"));
                return;
            }
            _setEditMode(oView, true);
        },

        onPressRefresh: async function (oContextOrEvent) {
            var oView = this._view;
            var oContext = oContextOrEvent && typeof oContextOrEvent.getPath === "function"
                ? oContextOrEvent
                : (oView && oView.getBindingContext ? oView.getBindingContext() : null);
            if (!oView || !oContext) return;

            var oViewState = oView.getModel("requisitionView");
            if (oViewState && oViewState.getProperty("/isEditing")) {
                MessageToast.show(_getText(oView, "finishEditingBeforeRefresh"));
                return;
            }

            var oObjectPage = oView.byId(oView.getId() + "--fe::ObjectPage");
            var oBusyControl = oObjectPage || oView;
            oBusyControl.setBusy(true);
            try {
                if (typeof oContext.requestRefresh === "function") {
                    await oContext.requestRefresh();
                }
                var oBidCode = oView.byId(oView.getId() + "--fe::CustomSubSection::RequisitionDetails--InputBidCode");
                if (oBidCode) oBidCode.setSelectedKey(oContext.getProperty("bidCode") || "");
                _notifyRequisitionDataChanged(oContext);
                MessageToast.show(_getText(oView, "requisitionRefreshed"));
            } catch (oError) {
                console.error("[CreateRequisitionActions] Refresh error:", oError);
                MessageToast.show(_getText(oView, "unableToRefresh"));
            } finally {
                oBusyControl.setBusy(false);
            }
        },

        onPressBack: function () {
            var oView = this._view;
            var oRouter = oView.getController().getAppComponent().getRouter();
            UnsavedChangesGuard.confirmLeave(function () {
                oRouter.navTo("EligiblePositionsMainPage", {}, true);
            });
        },

        onPressSave: async function (oContext) {
            var oView = this._view;

            if (!oContext) {
                MessageBox.error(_getText(oView, "noActiveRequisitionContext"));
                return;
            }

            var oObjectPage = oView.byId(oView.getId() + "--fe::ObjectPage");
            var oBusyControl = oObjectPage || oView;
            oBusyControl.setBusy(true);

            try {
                var oFormData = _getFormData(oView, oContext);
                var oResult = await _executeAction(oView, oContext, "saveRequisition", oFormData);

                if (oResult && oResult.success) {
                    var sRequisitionId = _getContextProperty(oContext, "requisitionId") || "";
                    _setEditMode(oView, false);
                    _notifyRequisitionDataChanged(oContext, oResult.requisitionKey);
                    MessageBox.success(
                        oResult.message || _getText(oView, "requisitionSavedSuccess", [sRequisitionId]),
                        {
                            title: _getText(oView, "requisitionSavedTitle"),
                            onClose: function () {
                                if (oResult.requisitionKey && oResult.requisitionKey !== _getContextProperty(oContext, "ID")) {
                                    var oRouter = oView.getController().getAppComponent().getRouter();
                                    oRouter.navTo("RequisitionsObjectPage", {
                                        RequisitionsKey: oResult.requisitionKey
                                    });
                                }
                            }
                        }
                    );
                } else {
                    MessageBox.error(oResult.message || _getText(oView, "requisitionSaveFailed"));
                }
            } catch (oError) {
                console.error("[CreateRequisitionActions] Save error:", oError);
                MessageBox.error(_getText(oView, "saveFailed") + oError.message);
            } finally {
                oBusyControl.setBusy(false);
            }
        },

        onPressSendToApproval: async function (oContext) {
            var oView = this._view;

            if (!oContext) {
                MessageBox.error(_getText(oView, "noActiveRequisitionContext"));
                return;
            }

            var oFormData = _getFormData(oView, oContext);

            if (!oFormData.reasonForVacancy) {
                MessageBox.error(_getText(oView, "selectReasonForVacancy"));
                return;
            }
            if (oFormData.flexibleLocationsCsv.split(",").filter(Boolean).length > MAX_ADDITIONAL_LOCATIONS) {
                MessageBox.error(_getText(oView, "maxAdditionalLocations", [MAX_ADDITIONAL_LOCATIONS]));
                return;
            }

            var oObjectPage = oView.byId(oView.getId() + "--fe::ObjectPage");
            var oBusyControl = oObjectPage || oView;
            oBusyControl.setBusy(true);

            try {
                var oResult = await _executeAction(oView, oContext, "sendToApproval", oFormData);

                if (oResult && oResult.success) {
                    var sRequisitionId = _getContextProperty(oContext, "requisitionId") || "";
                    _setEditMode(oView, false);
                    _notifyRequisitionDataChanged(oContext, oResult.requisitionKey);
                    MessageBox.success(
                        oResult.message || _getText(oView, "requisitionSentForApproval", [sRequisitionId]),
                        {
                            title: _getText(oView, "requisitionSentTitle"),
                            onClose: function () {
                                var oRouter = oView.getController().getAppComponent().getRouter();
                                oRouter.navTo("EligiblePositionsMainPage");
                            }
                        }
                    );
                } else {
                    MessageBox.error(oResult.message || _getText(oView, "requisitionSubmitFailed"));
                }
            } catch (oError) {
                console.error("[CreateRequisitionActions] SendToApproval error:", oError);
                MessageBox.error(_getText(oView, "submissionFailed") + oError.message);
            } finally {
                oBusyControl.setBusy(false);
            }
        },

        onPressCancel: async function (oContext) {
            var oView = this._view;

            if (!oContext) {
                var oRouter = oView.getController().getAppComponent().getRouter();
                UnsavedChangesGuard.confirmLeave(function () {
                    oRouter.navTo("EligiblePositionsMainPage");
                });
                return;
            }

            MessageBox.confirm(_getText(oView, "cancelRequisitionConfirm"), {
                title: _getText(oView, "confirmCancelTitle"),
                onClose: async function (sAction) {
                    if (sAction === MessageBox.Action.OK) {
                        var oObjectPage = oView.byId(oView.getId() + "--fe::ObjectPage");
                        var oBusyControl = oObjectPage || oView;
                        oBusyControl.setBusy(true);

                        try {
                            var oResult = await _executeAction(oView, oContext, "discardRequisition", null);

                            if (oResult && oResult.success) {
                                MessageToast.show(oResult.message || _getText(oView, "draftDiscarded"));
                            }

                            _setEditMode(oView, false);
                            _notifyRequisitionDataChanged(oContext);
                            var oRouter = oView.getController().getAppComponent().getRouter();
                            oRouter.navTo("EligiblePositionsMainPage");
                        } catch (oError) {
                            console.error("[CreateRequisitionActions] Discard error:", oError);
                            MessageBox.error(_getText(oView, "discardFailed") + oError.message);
                        } finally {
                            oBusyControl.setBusy(false);
                        }
                    }
                }
            });
        }
    };
});
