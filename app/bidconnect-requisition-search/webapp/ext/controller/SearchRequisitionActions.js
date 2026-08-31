sap.ui.define([
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/UnsavedChangesGuard"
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
     * Collects form values using view.byId() — no registry scanning.
     */
    function _getFormData(oView, oContext) {
        var oReasonCombo = oView.byId( oView.getId() + "--fe::CustomSubSection::RequisitionDetails--SearchComboReasonForVacancy");
        var oMultiCombo = oView.byId(oView.getId() + "--fe::CustomSubSection::RequisitionDetails--SearchMultiComboLocations");
        var oWorkScheduleInput = oView.byId(oView.getId() +"--fe::CustomSubSection::RequisitionDetails--SearchInputWorkSchedule");
        var oBidCodeInput = oView.byId(oView.getId() +"--fe::CustomSubSection::RequisitionDetails--SearchInputBidCode");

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

    function _getBidCode(oView, oContext) {
        var oBidCodeInput = oView.byId(oView.getId() + "--fe::CustomSubSection::RequisitionDetails--SearchInputBidCode");
        return oBidCodeInput
            ? String(oBidCodeInput.getSelectedKey ? oBidCodeInput.getSelectedKey() : oBidCodeInput.getValue()).trim()
            : _getContextProperty(oContext, "bidCode");
    }

    function _filterRequisitionAwardDetails(oAwardState) {
        if (!oAwardState) return;
        var sContractSection = String(oAwardState.getProperty("/contractSection") || "").trim();
        var sHowFilled = String(oAwardState.getProperty("/howFilled") || "").trim();
        var aContracts = oAwardState.getProperty("/contractSections") || [];
        var aHowFilled = oAwardState.getProperty("/howFilledOptions") || [];

        var aFilteredContracts = aContracts.filter(function (oRow) {
            if (!oRow.key || !sHowFilled) return true;
            var aCodes = Array.isArray(oRow.howFilledCodes) ? oRow.howFilledCodes.map(String) : [];
            return aCodes.indexOf("") >= 0 || aCodes.indexOf(sHowFilled) >= 0;
        });
        oAwardState.setProperty("/filteredContractSections", aFilteredContracts);

        var oSelectedContract = aContracts.find(function (oRow) {
            return String(oRow.key || "") === sContractSection;
        });
        var aContractHowFilled = oSelectedContract && Array.isArray(oSelectedContract.howFilledCodes)
            ? oSelectedContract.howFilledCodes.map(String) : [];
        var bWildcard = aContractHowFilled.indexOf("") >= 0;
        var aFilteredHowFilled = aHowFilled.filter(function (oRow) {
            if (!oRow.key || !sContractSection || bWildcard) return true;
            return aContractHowFilled.indexOf(String(oRow.key)) >= 0;
        });
        oAwardState.setProperty("/filteredHowFilled", aFilteredHowFilled);
    }

    function _isRequisitionAwardDetailCombinationValid(oAwardState) {
        if (!oAwardState) return true;
        var sContractSection = String(oAwardState.getProperty("/contractSection") || "").trim();
        var sHowFilled = String(oAwardState.getProperty("/howFilled") || "").trim();
        if (!sContractSection || !sHowFilled) return true;
        var aContracts = oAwardState.getProperty("/contractSections") || [];
        var oContract = aContracts.find(function (oRow) {
            return String(oRow.key || "") === sContractSection;
        });
        if (!oContract) return false;
        var aCodes = Array.isArray(oContract.howFilledCodes) ? oContract.howFilledCodes.map(String) : [];
        return aCodes.indexOf("") >= 0 || aCodes.indexOf(sHowFilled) >= 0;
    }

    function _findAwardDispositionMapping(oStatusState, sAwardDisposition) {
        if (!oStatusState || String(sAwardDisposition || '').trim() === '') return null;
        var aMappings = oStatusState.getProperty('/allowedMappings') || [];
        return aMappings.find(function (oRow) {
            return String(oRow.AwardDispStat) === String(sAwardDisposition);
        }) || null;
    }

    function _ensureMappedReasonItem(oStatusState, oMapping) {
        if (!oStatusState || !oMapping || !String(oMapping.ReqStatReas || '').trim()) return;
        var aItems = (oStatusState.getProperty('/reasonItems') || []).slice();
        var sReason = String(oMapping.ReqStatReas || '');
        if (!aItems.some(function (oItem) { return String(oItem.ReqStatReas || '') === sReason; })) {
            aItems.push({
                ReqStat: Number(oMapping.ReqStat),
                ReqStatReas: sReason,
                ReqStatReasDesc: oMapping.ReqStatReasDesc || ''
            });
            aItems.sort(function (a, b) {
                return String(a.ReqStatReas || '').localeCompare(String(b.ReqStatReas || ''), undefined, { numeric: true });
            });
            oStatusState.setProperty('/reasonItems', aItems);
        }
    }

    function _refreshAwardDispositionOptions(oStatusState) {
        if (!oStatusState) return [];
        var sStatusCode = String(oStatusState.getProperty("/statusCode") || "").trim();
        var sReasonCode = String(oStatusState.getProperty("/statusReasonCode") || "").trim();
        var aMappings = oStatusState.getProperty("/allowedMappings") || [];
        var aFiltered = aMappings.filter(function (oRow) {
            if (sStatusCode && String(oRow.ReqStat) !== sStatusCode) return false;
            if (sReasonCode && String(oRow.ReqStatReas || "") !== sReasonCode) return false;
            return true;
        });
        oStatusState.setProperty("/filteredAwardDispositionItems", aFiltered);
        return aFiltered;
    }

    async function _loadStatusReasonOptions(oSource, sStatusCode) {
        var oStatusState = oSource && oSource.getModel("requisitionStatusMaintenance");
        if (!oStatusState) return;
        var iStatusCode = Number(sStatusCode);
        if (!Number.isFinite(iStatusCode)) {
            oStatusState.setProperty("/reasonItems", []);
            _refreshAwardDispositionOptions(oStatusState);
            return;
        }
        var aMappings = oStatusState.getProperty("/allowedMappings") || [];
        var mReasons = {};
        aMappings.filter(function (oRow) { return Number(oRow.ReqStat) === iStatusCode; }).forEach(function (oRow) {
            var sKey = String(oRow.ReqStatReas || "");
            if (!sKey || mReasons[sKey]) return;
            mReasons[sKey] = {
                ReqStat: Number(oRow.ReqStat),
                ReqStatReas: sKey,
                ReqStatReasDesc: oRow.ReqStatReasDesc || ""
            };
        });
        var aItems = Object.keys(mReasons).map(function (sKey) { return mReasons[sKey]; });
        aItems.sort(function (a, b) {
            return String(a.ReqStatReas || "").localeCompare(String(b.ReqStatReas || ""), undefined, { numeric: true });
        });
        oStatusState.setProperty("/reasonItems", aItems);
        var oSelectedAwardMapping = _findAwardDispositionMapping(oStatusState, oStatusState.getProperty('/awardDispositionStatus'));
        if (oSelectedAwardMapping && Number(oSelectedAwardMapping.ReqStat) === iStatusCode) {
            _ensureMappedReasonItem(oStatusState, oSelectedAwardMapping);
        }
        _refreshAwardDispositionOptions(oStatusState);
    }

    function _getMaintenanceData(oView, oContext) {
        var oStatusState = oView.getModel("requisitionStatusMaintenance");
        var oAwardState = oView.getModel("requisitionAwardMaintenance");
        var oPageState = oView.getModel("requisitionPageState");
        var bStatusEditable = Boolean(oPageState && oPageState.getProperty("/statusOverrideEditable"));
        var bAwardDetailsEditable = Boolean(oPageState && oPageState.getProperty("/awardDetailsEditable"));
        var oData = { bidCode: _getBidCode(oView, oContext) };

        if (bAwardDetailsEditable && oAwardState) {
            var sContractSection = String(oAwardState.getProperty("/contractSection") || "").trim();
            var sHowFilled = String(oAwardState.getProperty("/howFilled") || "").trim();
            var sOtherAgreement = String(oAwardState.getProperty("/otherAgreement") || "").trim();
            var sCurrentContractSection = String(_getContextProperty(oContext, "contractSection") || "").trim();
            var sCurrentHowFilled = String(_getContextProperty(oContext, "howFilled") || "").trim();
            var sCurrentOtherAgreement = String(_getContextProperty(oContext, "otherAgreement") || "").trim();
            var bAwardDetailsChanged = sContractSection !== sCurrentContractSection ||
                sHowFilled !== sCurrentHowFilled || sOtherAgreement !== sCurrentOtherAgreement;
            if (bAwardDetailsChanged) {
                if (!sContractSection || !sHowFilled || !sOtherAgreement) {
                    throw new Error(_getText(oView, "awardDetailsRequired"));
                }
                if (!_isRequisitionAwardDetailCombinationValid(oAwardState)) {
                    throw new Error(_getText(oView, "invalidAwardCombination"));
                }
                oData.contractSection = sContractSection;
                oData.howFilled = Number(sHowFilled);
                oData.otherAgreement = sOtherAgreement;
            }
        }

        if (!bStatusEditable || !oStatusState) return oData;

        var sStatusCode = String(oStatusState.getProperty("/statusCode") || "").trim();
        var sReasonCode = String(oStatusState.getProperty("/statusReasonCode") || "").trim();
        var sAwardDisposition = String(oStatusState.getProperty("/awardDispositionStatus") || "").trim();
        var oAwardMapping = _findAwardDispositionMapping(oStatusState, sAwardDisposition);
        if (oAwardMapping) {
            if (!sStatusCode) sStatusCode = String(oAwardMapping.ReqStat || '').trim();
            if (!sReasonCode) sReasonCode = String(oAwardMapping.ReqStatReas || '').trim();
            oStatusState.setProperty('/statusCode', sStatusCode);
            oStatusState.setProperty('/statusReasonCode', sReasonCode);
            _ensureMappedReasonItem(oStatusState, oAwardMapping);
        }
        var sCurrentStatusCode = String(_getContextProperty(oContext, "requisitionStatusCode") || "").trim();
        var sCurrentReasonCode = String(_getContextProperty(oContext, "requisitionStatusReasonCode") || "").trim();
        var sCurrentAwardDisposition = String(_getContextProperty(oContext, "awardDispositionStatus") || "").trim();
        var bStateChanged = sStatusCode !== sCurrentStatusCode || sReasonCode !== sCurrentReasonCode || sAwardDisposition !== sCurrentAwardDisposition;

        if (!bStateChanged) return oData;
        if (!sStatusCode) throw new Error(_getText(oView, "selectRequisitionStatus"));
        if (!sReasonCode) throw new Error(_getText(oView, "selectStatusReason"));
        if (!sAwardDisposition) throw new Error(_getText(oView, "selectAwardDisposition"));
        oData.requisitionStatusCode = Number(sStatusCode);
        oData.requisitionStatusReasonCode = sReasonCode;
        oData.awardDispositionStatus = Number(sAwardDisposition);
        return oData;
    }

    /**
     * Resets the model to read-only and fires the edit-complete event.
     */
    function _exitEditMode(oView, oContext) {
        UnsavedChangesGuard.deactivate("requisition-edit");

        var oPageState = oView.getModel("requisitionPageState");
        if (oPageState) {
            oPageState.setProperty("/editMode", false);
            oPageState.setProperty("/draftEditMode", false);
            oPageState.setProperty("/bidCodeOnlyEditMode", false);
            oPageState.setProperty("/bidCodeEditable", false);
            oPageState.setProperty("/statusOverrideEditable", false);
            oPageState.setProperty("/awardDetailsEditable", false);
        }

        if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
            window.dispatchEvent(new CustomEvent("bidconnect:requisition-edit-complete", {
                detail: {
                    requisitionId: _getContextProperty(oContext, "requisitionId") ||
                        _getContextProperty(oContext, "ID") || ""
                }
            }));
        }
    }

    async function _executeAction(oView, oContext, sActionName, oParams) {
        var oModel = oView.getModel();
        var sActionPath = oContext.getPath() + "/htr.e0006.bidconnect.cjbt.CjbtService." + sActionName + "(...)";
        var oActionContext = oModel.bindContext(sActionPath, null, { $$groupId: "$direct" });

        if (oParams) {
            Object.keys(oParams).forEach(function (sKey) {
                oActionContext.setParameter(sKey, oParams[sKey]);
            });
        }

        await oActionContext.execute("$direct");
        var oResult = oActionContext.getBoundContext().getObject();

        // After a bound action that returns a non-entity response, the V4 model
        // may leave the entity context in a stale state (blank row in the list).
        // Explicitly refresh the entity context to re-read its data.
        if (oContext && typeof oContext.refresh === "function") {
            oContext.refresh();
        }

        return oResult;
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

    async function _refreshContext(oContext) {
        if (oContext && typeof oContext.requestRefresh === "function") {
            await oContext.requestRefresh();
        }
    }

    function _returnToSearch(oView) {
        var oRouter = oView.getController().getAppComponent().getRouter();
        oRouter.navTo("RequisitionsMain", {}, true);
    }

    return {
        onRequisitionStatusChange: async function (oEvent) {
            var oSource = oEvent.getSource();
            var oStatusState = oSource.getModel("requisitionStatusMaintenance");
            if (!oStatusState) return;
            var sStatusCode = String(oSource.getSelectedKey() || "");
            oStatusState.setProperty("/statusCode", sStatusCode);
            oStatusState.setProperty("/statusReasonCode", "");
            oStatusState.setProperty("/awardDispositionStatus", "");
            await _loadStatusReasonOptions(oSource, sStatusCode);
        },

        onRequisitionStatusReasonChange: function (oEvent) {
            var oSource = oEvent.getSource();
            var oStatusState = oSource.getModel("requisitionStatusMaintenance");
            if (!oStatusState) return;
            var sReasonCode = String(oSource.getSelectedKey() || "");
            oStatusState.setProperty("/statusReasonCode", sReasonCode);
            var aFiltered = _refreshAwardDispositionOptions(oStatusState);
            if (aFiltered.length === 1) {
                oStatusState.setProperty("/awardDispositionStatus", String(aFiltered[0].AwardDispStat));
            } else {
                oStatusState.setProperty("/awardDispositionStatus", "");
                if (aFiltered.length > 1) {
                    MessageToast.show(_getText(this._view, "selectAwardDispositionForStatus"));
                }
            }
        },

        onAwardDispositionChange: async function (oEvent) {
            var oSource = oEvent.getSource();
            var oStatusState = oSource.getModel("requisitionStatusMaintenance");
            if (!oStatusState) return;
            var sAwardDisposition = String(oSource.getSelectedKey() || "");
            var aMappings = oStatusState.getProperty("/allowedMappings") || [];
            var oMapping = aMappings.find(function (oRow) {
                return String(oRow.AwardDispStat) === sAwardDisposition;
            });
            oStatusState.setProperty("/awardDispositionStatus", sAwardDisposition);
            if (!oMapping) return;
            oStatusState.setProperty("/statusCode", String(oMapping.ReqStat));
            oStatusState.setProperty("/statusReasonCode", String(oMapping.ReqStatReas || ""));
            await _loadStatusReasonOptions(oSource, String(oMapping.ReqStat));
            _ensureMappedReasonItem(oStatusState, oMapping);
            oStatusState.setProperty("/statusReasonCode", String(oMapping.ReqStatReas || ""));
            _refreshAwardDispositionOptions(oStatusState);
        },

        onRequisitionContractSectionChange: function (oEvent) {
            var oState = oEvent.getSource().getModel("requisitionAwardMaintenance");
            if (!oState) return;
            oState.setProperty("/contractSection", String(oEvent.getSource().getSelectedKey() || ""));
            _filterRequisitionAwardDetails(oState);
        },

        onRequisitionHowFilledChange: function (oEvent) {
            var oState = oEvent.getSource().getModel("requisitionAwardMaintenance");
            if (!oState) return;
            oState.setProperty("/howFilled", String(oEvent.getSource().getSelectedKey() || ""));
            _filterRequisitionAwardDetails(oState);
        },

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

        onPressSaveDraft: async function (oContext) {
            var oView = this._view;
            if (!oContext) {
                MessageBox.error(_getText(oView, "noActiveRequisitionContext"));
                return;
            }

            var oObjectPage = oView.byId(oView.getId() + "--fe::ObjectPage");
            var oBusyControl = oObjectPage || oView;
            oBusyControl.setBusy(true);
            try {
                var oResult = await _executeAction(oView, oContext, "saveRequisition", _getFormData(oView, oContext));
                if (oResult && oResult.success) {
                    var sRequisitionId = _getContextProperty(oContext, "requisitionId") || "";
                    await _refreshContext(oContext);
                    _notifyRequisitionDataChanged(oContext, oResult.requisitionKey);
                    _exitEditMode(oView, oContext);
                    MessageBox.success(
                        oResult.message || _getText(oView, "requisitionSavedSuccess", [sRequisitionId]),
                        { title: _getText(oView, "requisitionSavedTitle") }
                    );
                } else {
                    MessageBox.error(oResult.message || _getText(oView, "requisitionSaveFailed"));
                }
            } catch (oError) {
                console.error("[SearchRequisitionActions] Save error:", oError);
                MessageBox.error(_getText(oView, "saveFailed") + oError.message);
            } finally {
                oBusyControl.setBusy(false);
            }
        },

        onPressSaveBidCode: async function (oContext) {
            var oView = this._view;
            if (!oContext) {
                MessageBox.error(_getText(oView, "noActiveRequisitionContext"));
                return;
            }

            var oObjectPage = oView.byId(oView.getId() + "--fe::ObjectPage");
            var oBusyControl = oObjectPage || oView;
            oBusyControl.setBusy(true);
            try {
                var oResult = await _executeAction(oView, oContext, "updateRequisitionBidCode", _getMaintenanceData(oView, oContext));
                if (oResult && oResult.success) {
                    var sRequisitionId = _getContextProperty(oContext, "requisitionId") || "";
                    _exitEditMode(oView, oContext);
                    _notifyRequisitionDataChanged(oContext, oResult.requisitionKey);
                    MessageToast.show(
                        oResult.message || _getText(oView, "requisitionUpdatedSuccess", [sRequisitionId])
                    );
                } else {
                    MessageBox.error(oResult.message || _getText(oView, "bidCodeUpdateFailed"));
                }
            } catch (oError) {
                console.error("[SearchRequisitionActions] Requisition maintenance update error:", oError);
                MessageBox.error(_getText(oView, "updateFailed") + oError.message);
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

            var oObjectPage = oView.byId(oView.getId() + "--fe::ObjectPage");
            var oBusyControl = oObjectPage || oView;
            oBusyControl.setBusy(true);
            try {
                var oResult = await _executeAction(oView, oContext, "sendToApproval", oFormData);
                if (oResult && oResult.success) {
                    var sRequisitionId = _getContextProperty(oContext, "requisitionId") || "";
                    UnsavedChangesGuard.deactivate("requisition-edit");
                    _notifyRequisitionDataChanged(oContext, oResult.requisitionKey);
                    MessageBox.success(
                        oResult.message || _getText(oView, "requisitionSentForApproval", [sRequisitionId]),
                        {
                            title: _getText(oView, "requisitionSentTitle"),
                            onClose: function () {
                                _returnToSearch(oView);
                            }
                        }
                    );
                } else {
                    MessageBox.error(oResult.message || _getText(oView, "requisitionSubmitFailed"));
                }
            } catch (oError) {
                console.error("[SearchRequisitionActions] Submit error:", oError);
                MessageBox.error(_getText(oView, "submissionFailed") + oError.message);
            } finally {
                oBusyControl.setBusy(false);
            }
        },

        onPressCancelRequisition: function (oContext) {
            var oView = this._view;
            if (!oContext) {
                MessageBox.error(_getText(oView, "noActiveRequisitionContext"));
                return;
            }

            var bDraft = String(oContext.getProperty("status") || "").toUpperCase() === "DRAFT";
            var sConfirmText = bDraft
                ? _getText(oView, "cancelDraftConfirm")
                : _getText(oView, "cancelRequisitionConfirm");

            MessageBox.confirm(sConfirmText, {
                title: bDraft ? _getText(oView, "deleteDraftTitle") : _getText(oView, "confirmCancellationTitle"),
                emphasizedAction: MessageBox.Action.OK,
                onClose: async function (sAction) {
                    if (sAction !== MessageBox.Action.OK) {
                        return;
                    }

                    var oObjectPage = oView.byId(oView.getId() + "--fe::ObjectPage");
                    var oBusyControl = oObjectPage || oView;
                    oBusyControl.setBusy(true);
                    try {
                        var oResult = await _executeAction(oView, oContext, "cancelRequisition", null);
                        if (oResult && oResult.success) {
                            _notifyRequisitionDataChanged(oContext, oResult.requisitionKey);
                            MessageToast.show(oResult.message || _getText(oView, "requisitionCancelled"));
                            UnsavedChangesGuard.deactivate("requisition-edit");
                            _returnToSearch(oView);
                        } else {
                            MessageBox.error(oResult.message || _getText(oView, "cancelFailed"));
                        }
                    } catch (oError) {
                        console.error("[SearchRequisitionActions] Cancel error:", oError);
                        MessageBox.error(_getText(oView, "cancellationFailed") + oError.message);
                    } finally {
                        oBusyControl.setBusy(false);
                    }
                }
            });
        }
    };
});
