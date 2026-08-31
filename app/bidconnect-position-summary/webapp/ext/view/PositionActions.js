sap.ui.define([
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "sap/m/Dialog",
    "sap/m/Button",
    "sap/m/Label",
    "sap/m/Text",
    "sap/m/VBox",
    "sap/m/ComboBox",
    "sap/m/MultiComboBox",
    "sap/m/Input",
    "sap/m/MessageStrip",
    "sap/ui/core/Item",
    "sap/ui/model/Sorter",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/layout/form/SimpleForm",
    "htr/e0006/bidconnect/positionsummary/ext/util/UnsavedChangesGuard"
], function (
    MessageBox,
    MessageToast,
    Dialog,
    Button,
    Label,
    Text,
    VBox,
    ComboBox,
    MultiComboBox,
    Input,
    MessageStrip,
    Item,
    Sorter,
    Filter,
    FilterOperator,
    SimpleForm,
    UnsavedChangesGuard
) {
    "use strict";

    const POSITION_TABLE_ID = "idTablePositionSummaryUI004";
    const UPDATE_GROUP_ID = "requisitionUpdateGroup";
    const MAX_ADDITIONAL_LOCATIONS = 5;

    function _getText(oHandlerContext, oEvent, sKey, aArgs) {
        var oView = _getView(oHandlerContext, oEvent);
        var oModel = oView && oView.getModel("i18n");
        var oBundle = oModel && oModel.getResourceBundle();
        return oBundle ? oBundle.getText(sKey, aArgs) : sKey;
    }

    /**
     * Walks up the control tree looking for the FPM macros:Table (TableAPI)
     * or the inner sap.ui.mdc.Table.
     */
    function _findParentTable(oControl) {
        let oCurrent = oControl;
        while (oCurrent) {
            if (oCurrent && oCurrent.isA) {
                // Prefer the FPM TableAPI wrapper if present
                if (oCurrent.isA("sap.fe.macros.table.TableAPI") || oCurrent.isA("sap.fe.macros.Table")) {
                    return oCurrent;
                }
                if (oCurrent.isA("sap.ui.mdc.Table")) {
                    return oCurrent;
                }
            }
            oCurrent = oCurrent.getParent ? oCurrent.getParent() : null;
        }
        return null;
    }

    /**
     * Finds the Position table via the FPM Table API — first by walking up
     * from the event source, then by direct byId lookup on the handler context.
     */
    function _findPositionTable(oHandlerContext, oEvent) {
        // Strategy 1: Walk up from event source
        const oSource = oEvent && oEvent.getSource ? oEvent.getSource() : null;
        const oParentTable = _findParentTable(oSource);
        if (oParentTable) {
            return oParentTable;
        }

        // Strategy 2: Direct byId lookup
        if (oHandlerContext && oHandlerContext.byId) {
            const oTable = oHandlerContext.byId(POSITION_TABLE_ID);
            if (oTable) {
                return oTable;
            }
        }

        return null;
    }

    function _getAppComponent(oHandlerContext, oEvent) {
        // In FPM extension handlers, oHandlerContext is the page controller
        if (oHandlerContext && oHandlerContext.getAppComponent) {
            return oHandlerContext.getAppComponent();
        }
        return null;
    }

    function _setMassMode(oHandlerContext, oEvent, oTable, bMassMode) {
        const oAppComponent = _getAppComponent(oHandlerContext, oEvent);
        const oSelectionModel = oAppComponent && oAppComponent.getModel
            ? oAppComponent.getModel("positionSelection")
            : null;

        // Use the FPM Table API to clear selection and switch mode
        if (oTable && typeof oTable.clearSelection === "function") {
            oTable.clearSelection();
        }
        if (oSelectionModel) {
            oSelectionModel.setProperty("/massMode", Boolean(bMassMode));
        }

        // Apply selection mode via FPM Table API (setSelectionMode)
        var sMode = bMassMode ? "Multi" : "Single";
        if (oTable && typeof oTable.setSelectionMode === "function") {
            oTable.setSelectionMode(sMode);
        } else if (oTable && typeof oTable.getContent === "function") {
            // Fallback: access the inner sap.m.Table
            var oInnerTable = oTable.getContent();
            if (oInnerTable && typeof oInnerTable.setMode === "function") {
                oInnerTable.setMode(bMassMode ? "MultiSelect" : "SingleSelectLeft");
            }
        }
    }

    function _isMassMode(oHandlerContext, oEvent) {
        const oAppComponent = _getAppComponent(oHandlerContext, oEvent);
        const oSelectionModel = oAppComponent && oAppComponent.getModel
            ? oAppComponent.getModel("positionSelection")
            : null;
        return Boolean(oSelectionModel && oSelectionModel.getProperty("/massMode"));
    }

    function _getView(oHandlerContext, oEvent) {
        // In FPM extension handlers, oHandlerContext is the page controller
        if (oHandlerContext && oHandlerContext.getView) {
            return oHandlerContext.getView();
        }
        return null;
    }

    function _getErrorMessage(oError) {
        if (!oError) {
            return "Unknown error";
        }

        return oError.message ||
            (oError.cause && oError.cause.message) ||
            String(oError);
    }

    function _getSelectedRows(oTable) {
        // FPM Table API: getSelectedContexts returns OData V4 contexts
        var aSelectedContexts = typeof oTable.getSelectedContexts === "function"
            ? oTable.getSelectedContexts()
            : [];

        return (aSelectedContexts || []).map(function (oContext) {
            return typeof oContext.getObject === "function" ? oContext.getObject() : null;
        }).filter(Boolean);
    }

    function _validateSelectedRows(oHandlerContext, oEvent, aSelectedRows) {
        const aMissingIds = aSelectedRows.filter(function (oRow) {
            return !oRow.positionId;
        });
        if (aMissingIds.length > 0) {
            MessageBox.error(_getText(oHandlerContext, oEvent, "rowsMissingPositionId"));
            return false;
        }

        const aRowsWithRequisition = aSelectedRows.filter(function (oRow) {
            const sRequisitionStatus = String(oRow.requisitionStatus || "").trim().toLowerCase();
            const sApprovalStatus = String(oRow.requisitionApprovalStatus || "").trim().toLowerCase();
            const bInactive = sRequisitionStatus === "cancelled" || sRequisitionStatus === "closed" || sApprovalStatus === "cancelled";
            return Boolean(oRow.requisitionKey) && !bInactive;
        });
        if (aRowsWithRequisition.length > 0) {
            const aExamples = aRowsWithRequisition.slice(0, 5).map(function (oRow) {
                return (oRow.positionId || "Position") + " -> " +
                    (oRow.requisitionId || oRow.requisitionKey);
            });
            const sMore = aRowsWithRequisition.length > aExamples.length
                ? "\n..." + _getText(oHandlerContext, oEvent, "andMorePositions", [aRowsWithRequisition.length - aExamples.length])
                : "";

            MessageBox.warning(
                _getText(oHandlerContext, oEvent, "requisitionAlreadyExists") + "\n\n" +
                aExamples.join("\n") + sMore +
                "\n\n" + _getText(oHandlerContext, oEvent, "removeRowsAndRetry")
            );
            return false;
        }

        return true;
    }

    function _refreshPositionTable(oTable) {
        if (!oTable) return;
        // FPM Table API: use getRowBinding for the list binding
        var oBinding = typeof oTable.getRowBinding === "function"
            ? oTable.getRowBinding()
            : (typeof oTable.getBinding === "function" ? oTable.getBinding("items") : null);

        if (oBinding && typeof oBinding.refresh === "function") {
            oBinding.refresh();
        }
        if (typeof oTable.clearSelection === "function") {
            oTable.clearSelection();
        }
    }

    function _commonWorkSchedule(aSelectedRows) {
        const aSchedules = Array.from(new Set(
            aSelectedRows.map(function (oRow) {
                return String(oRow.workSchedule || "").trim();
            }).filter(Boolean)
        ));

        return aSchedules.length === 1 ? aSchedules[0] : "";
    }

    function _selectedPositionSummary(aPositionIds) {
        const iVisibleLimit = 10;
        const aVisibleIds = aPositionIds.slice(0, iVisibleLimit);
        const sSuffix = aPositionIds.length > iVisibleLimit
            ? " and " + (aPositionIds.length - iVisibleLimit) + " more"
            : "";
        return aVisibleIds.join(", ") + sSuffix;
    }

    function _bindLookupItems(oControl, sPath, bHeadquartersOnly) {
        oControl.bindItems({
            path: bHeadquartersOnly ? "/Headquarters" : sPath,
            sorter: new Sorter(bHeadquartersOnly ? "name" : "description"),
            template: new Item({
                key: "{code}",
                text: bHeadquartersOnly ? "{= ${name} || ${code} }" : "{= ${description} || ${code} }"
            }),
            templateShareable: false
        });
    }

    async function _executeBulkCreate(oModel, mParameters) {
        const oOperation = oModel.bindContext("/createDraftRequisitions(...)");
        Object.keys(mParameters).forEach(function (sName) {
            oOperation.setParameter(sName, mParameters[sName]);
        });
        await oOperation.execute();
        const oResultContext = oOperation.getBoundContext();
        return oResultContext ? oResultContext.getObject() : null;
    }

    function _openBulkCreateDialog(oHandlerContext, oEvent, oTable, aSelectedRows) {
        const oModel = oTable.getModel();
        const oView = _getView(oHandlerContext, oEvent);
        const aPositionIds = aSelectedRows.map(function (oRow) {
            return oRow.positionId;
        });

        const oReasonCombo = new ComboBox({
            width: "100%",
            placeholder: _getText(oHandlerContext, oEvent, "selectReasonPlaceholder")
        });
        _bindLookupItems(oReasonCombo, "/VacancyReasons");

        const oLocationsCombo = new MultiComboBox({
            width: "100%",
            placeholder: _getText(oHandlerContext, oEvent, "selectLocationsPlaceholder"),
            selectionChange: function (oSelectionEvent) {
                const bSelected = oSelectionEvent.getParameter("selected");
                const oChangedItem = oSelectionEvent.getParameter("changedItem");
                const aSelectedKeys = oLocationsCombo.getSelectedKeys();

                if (bSelected && aSelectedKeys.length > MAX_ADDITIONAL_LOCATIONS) {
                    const sChangedKey = oChangedItem && oChangedItem.getKey();
                    oLocationsCombo.setSelectedKeys(aSelectedKeys.filter(function (sKey) {
                        return sKey !== sChangedKey;
                    }));
                    MessageToast.show(_getText(oHandlerContext, oEvent, "maxAdditionalLocations", [MAX_ADDITIONAL_LOCATIONS]));
                }
            }
        });
        _bindLookupItems(oLocationsCombo, "/Locations", true);

        const oWorkScheduleInput = new Input({
            width: "100%",
            maxLength: 200,
            value: _commonWorkSchedule(aSelectedRows),
            placeholder: _getText(oHandlerContext, oEvent, "enterWorkSchedulePlaceholder")
        });

        const oForm = new SimpleForm({
            editable: true,
            layout: "ResponsiveGridLayout",
            labelSpanXL: 4,
            labelSpanL: 4,
            labelSpanM: 4,
            labelSpanS: 12,
            adjustLabelSpan: false,
            emptySpanXL: 0,
            emptySpanL: 0,
            emptySpanM: 0,
            emptySpanS: 0,
            columnsXL: 1,
            columnsL: 1,
            columnsM: 1,
            content: [
                new Label({
                    text: _getText(oHandlerContext, oEvent, "labelReasonForVacancy"),
                    required: true,
                    labelFor: oReasonCombo
                }),
                oReasonCombo,
                new Label({
                    text: _getText(oHandlerContext, oEvent, "labelAdditionalLocations"),
                    labelFor: oLocationsCombo
                }),
                oLocationsCombo,
                new Label({
                    text: _getText(oHandlerContext, oEvent, "labelWorkSchedule"),
                    required: true,
                    labelFor: oWorkScheduleInput
                }),
                oWorkScheduleInput
            ]
        });

        let oDialog;
        const oCreateButton = new Button({
            text: _getText(oHandlerContext, oEvent, "createDraftRequisitionsBtn"),
            type: "Emphasized",
            press: async function () {
                const sReasonForVacancy = oReasonCombo.getSelectedKey();
                const sWorkSchedule = oWorkScheduleInput.getValue().trim();

                if (!sReasonForVacancy) {
                    MessageBox.error(_getText(oHandlerContext, oEvent, "selectReasonForAllPositions"));
                    return;
                }
                if (!sWorkSchedule) {
                    MessageBox.error(_getText(oHandlerContext, oEvent, "enterWorkScheduleForAll"));
                    return;
                }

                oDialog.setBusy(true);
                oCreateButton.setEnabled(false);

                try {
                    const oResult = await _executeBulkCreate(oModel, {
                        positionIdsCsv: aPositionIds.join(","),
                        reasonForVacancy: sReasonForVacancy,
                        flexibleLocationsCsv: oLocationsCombo.getSelectedKeys().join(","),
                        workSchedule: sWorkSchedule
                    });

                    if (!oResult || !oResult.success) {
                        throw new Error((oResult && oResult.message) || _getText(oHandlerContext, oEvent, "requisitionsCouldNotBeCreated"));
                    }

                    oDialog.setBusy(false);
                    oCreateButton.setEnabled(true);
                    UnsavedChangesGuard.deactivate("requisition-bulk-create");
                    oDialog.close();
                    _setMassMode(oHandlerContext, oEvent, oTable, false);
                    _refreshPositionTable(oTable);

                    MessageBox.success(
                        oResult.message ||
                        _getText(oHandlerContext, oEvent, "draftRequisitionsCreatedSuccess", [String(oResult.createdCount || aPositionIds.length)]),
                        {
                            title: _getText(oHandlerContext, oEvent, "draftRequisitionsCreatedTitle")
                        }
                    );
                } catch (oError) {
                    console.error("[PositionActions] Bulk Create Requisitions failed:", oError);
                    oDialog.setBusy(false);
                    oCreateButton.setEnabled(true);
                    MessageBox.error(
                        _getText(oHandlerContext, oEvent, "createRequisitionsFailed") + _getErrorMessage(oError)
                    );
                }
            }
        });

        oDialog = new Dialog({
            title: _getText(oHandlerContext, oEvent, "createDraftRequisitionsDialogTitle", [aPositionIds.length]),
            contentWidth: "38rem",
            horizontalScrolling: false,
            content: [
                new VBox({
                    width: "100%",
                    class: "sapUiSmallMargin",
                    items: [
                        new MessageStrip({
                            text: _getText(oHandlerContext, oEvent, "bulkCreateInfoStrip"),
                            type: "Information",
                            showIcon: true,
                            showCloseButton: false
                        }),
                        new Text({
                            text: _getText(oHandlerContext, oEvent, "selectedPositionsLabel") + " " + _selectedPositionSummary(aPositionIds),
                            wrapping: true,
                            class: "sapUiSmallMarginTop sapUiTinyMarginBottom"
                        }),
                        oForm
                    ]
                })
            ],
            beginButton: oCreateButton,
            endButton: new Button({
                text: _getText(oHandlerContext, oEvent, "cancelBtn"),
                press: function () {
                    UnsavedChangesGuard.confirmLeave(function () {
                        oDialog.close();
                    });
                }
            }),
            escapeHandler: function (oEscapePromise) {
                UnsavedChangesGuard.confirmLeave(function () {
                    oEscapePromise.resolve();
                }).then(function (bLeave) {
                    if (!bLeave) {
                        oEscapePromise.reject();
                    }
                });
            },
            afterClose: function () {
                UnsavedChangesGuard.deactivate("requisition-bulk-create");
                if (oView && oView.removeDependent) {
                    oView.removeDependent(oDialog);
                }
                oDialog.destroy();
            }
        });

        oDialog.setModel(oModel);
        if (oView && oView.addDependent) {
            oView.addDependent(oDialog);
        }
        UnsavedChangesGuard.activate("requisition-bulk-create", _getText(oHandlerContext, oEvent, "unsavedChangesGuardBulkCreate"));
        oDialog.open();
    }

    async function _createSingleDraft(oHandlerContext, oEvent, oTable, oSelectedRowData) {
        const sPositionId = oSelectedRowData.positionId;
        const oModel = oTable.getModel();
        const oAppComponent = _getAppComponent(oHandlerContext, oEvent);
        const oRouter = oAppComponent && oAppComponent.getRouter
            ? oAppComponent.getRouter()
            : null;

        if (!oModel || !oRouter) {
            MessageBox.error(_getText(oHandlerContext, oEvent, "appNotReady"));
            return;
        }

        oTable.setBusy(true);

        try {
            const oBinding = oModel.bindList(
                "/DraftInitWorkspace",
                null,
                null,
                null,
                { $$updateGroupId: UPDATE_GROUP_ID }
            );
            const oNewContext = oBinding.create({
                positionId: sPositionId
            });

            await oModel.submitBatch(UPDATE_GROUP_ID);
            await oNewContext.created();

            const oCreatedDraft = oNewContext.getObject();
            const sGeneratedBackendUuid =
                (oCreatedDraft && oCreatedDraft.ID) ||
                (oNewContext.getProperty && oNewContext.getProperty("ID"));
            if (!sGeneratedBackendUuid) {
                throw new Error(_getText(oHandlerContext, oEvent, "backendNoRequisitionId"));
            }

            const oRequisitionViewModel = oAppComponent.getModel && oAppComponent.getModel("requisitionView");
            if (oRequisitionViewModel) {
                oRequisitionViewModel.setProperty("/openNewDraftInEdit", true);
            }
            oRouter.navTo("RequisitionsObjectPage", {
                RequisitionsKey: sGeneratedBackendUuid
            });
        } catch (oError) {
            console.error("[PositionActions] Create Requisition failed:", oError);
            MessageBox.error(
                _getText(oHandlerContext, oEvent, "createRequisitionFailed") + _getErrorMessage(oError)
            );
        } finally {
            oTable.setBusy(false);
        }
    }

    return {
        onRefreshPositions: function (oEvent) {
            const oTable = _findPositionTable(this, oEvent);
            if (!oTable) {
                return;
            }
            _refreshPositionTable(oTable);
        },

        onEnterMassRequisitionMode: function (oEvent) {
            const oTable = _findPositionTable(this, oEvent);
            if (!oTable) {
                MessageBox.error(_getText(this, oEvent, "positionTableNotFound"));
                return;
            }
            _setMassMode(this, oEvent, oTable, true);
            MessageToast.show(_getText(this, oEvent, "massRequisitionModeEnabled"));
        },

        onExitMassRequisitionMode: function (oEvent) {
            const oTable = _findPositionTable(this, oEvent);
            if (!oTable) return;
            _setMassMode(this, oEvent, oTable, false);
        },

        onPressCreateRequisition: async function (oEvent) {
            const oTable = _findPositionTable(this, oEvent);

            if (!oTable) {
                MessageBox.error(_getText(this, oEvent, "positionTableNotFound"));
                return;
            }

            const aSelectedRows = _getSelectedRows(oTable);
            if (aSelectedRows.length === 0) {
                MessageBox.error(_isMassMode(this, oEvent)
                    ? _getText(this, oEvent, "selectTwoOrMorePositions")
                    : _getText(this, oEvent, "selectOnePosition"));
                return;
            }

            const bMassMode = _isMassMode(this, oEvent);
            if (bMassMode && aSelectedRows.length < 2) {
                MessageBox.information(_getText(this, oEvent, "massRequiresAtLeastTwo"));
                return;
            }
            if (!bMassMode && aSelectedRows.length > 1) {
                MessageBox.information(_getText(this, oEvent, "defaultModeOnePosition"));
                return;
            }

            if (!_validateSelectedRows(this, oEvent, aSelectedRows)) {
                return;
            }

            if (aSelectedRows.length === 1) {
                await _createSingleDraft(this, oEvent, oTable, aSelectedRows[0]);
                return;
            }

            _openBulkCreateDialog(this, oEvent, oTable, aSelectedRows);
        },

        onPressPositionRow: async function (oEvent) {
            var oRowContext = oEvent.getParameter("bindingContext");
            if (!oRowContext) {
                return;
            }

            var sRequisitionKey = oRowContext.getProperty("requisitionKey");
            if (!sRequisitionKey && typeof oRowContext.requestProperty === "function") {
                sRequisitionKey = await oRowContext.requestProperty("requisitionKey");
            }

            if (!sRequisitionKey) {
                return;
            }

            var oAppComponent = _getAppComponent(this, oEvent);
            var oRouter = oAppComponent && oAppComponent.getRouter
                ? oAppComponent.getRouter()
                : null;
            if (oRouter) {
                var oRequisitionViewModel = oAppComponent.getModel && oAppComponent.getModel("requisitionView");
                if (oRequisitionViewModel) {
                    oRequisitionViewModel.setProperty("/openNewDraftInEdit", false);
                    oRequisitionViewModel.setProperty("/isEditing", false);
                }
                UnsavedChangesGuard.deactivate("requisition-create");
                oRouter.navTo("RequisitionsObjectPage", {
                    RequisitionsKey: sRequisitionKey
                });
            }
        }
    };
});
