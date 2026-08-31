sap.ui.define([
    "sap/fe/core/PageController",
    "sap/m/library"
], function (PageController, mobileLibrary) {
    "use strict";

    var ButtonType = mobileLibrary.ButtonType;

    /**
     * Applies the correct selection mode on the FPM macros:Table using
     * the Table API. On page ready, we default to Single selection (radio
     * buttons). Mass mode switches to Multi (checkboxes).
     */
    function _applySelectionMode(oTable, bMassMode) {
        if (!oTable) return;
        if (typeof oTable.clearSelection === "function") {
            oTable.clearSelection();
        }
        var sMode = bMassMode ? "Multi" : "Single";
        if (typeof oTable.setSelectionMode === "function") {
            oTable.setSelectionMode(sMode);
        } else if (typeof oTable.getContent === "function") {
            // Fallback: access the inner sap.m.Table directly
            var oInnerTable = oTable.getContent();
            if (oInnerTable && typeof oInnerTable.setMode === "function") {
                oInnerTable.setMode(bMassMode ? "MultiSelect" : "SingleSelectLeft");
            }
        }
    }

    return PageController.extend(
        "htr.e0006.bidconnect.positionsummary.ext.view.Main",
        {
            onInit: function () {
                if (PageController.prototype.onInit) {
                    PageController.prototype.onInit.apply(this, arguments);
                }
                this._fnRequisitionDataChanged = this._refreshPositionResults.bind(this);
                if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
                    window.addEventListener("bidconnect:requisition-data-changed", this._fnRequisitionDataChanged);
                }
            },

            onPageReady: function () {
                var oSelectionModel = this.getView().getModel("positionSelection");
                if (oSelectionModel) {
                    oSelectionModel.setProperty("/massMode", false);
                }
                // Use FPM Table API to default to single selection on page load
                var oPositionTable = this.byId("idTablePositionSummaryUI004");
                _applySelectionMode(oPositionTable, false);

                // macros:Table actions get a generated ID prefix.
                // Find the button by walking the view's aggregated controls.
                var aButtons = this.getView().findAggregatedObjects(true, function (oEl) {
                    return oEl.isA && oEl.isA("sap.m.Button") &&
                        oEl.getId && oEl.getId().indexOf("create-requisition") > -1;
                });
                if (aButtons[0]) {
                    aButtons[0].setType(ButtonType.Emphasized);
                }
            },

            onExit: function () {
                if (this._fnRequisitionDataChanged && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
                    window.removeEventListener("bidconnect:requisition-data-changed", this._fnRequisitionDataChanged);
                }
                this._fnRequisitionDataChanged = null;
                if (PageController.prototype.onExit) {
                    PageController.prototype.onExit.apply(this, arguments);
                }
            },

            _refreshPositionResults: function () {
                // Use FPM Table API: getRowBinding for the list binding
                var oTable = this.byId("idTablePositionSummaryUI004");
                if (!oTable) return;
                var oBinding = typeof oTable.getRowBinding === "function"
                    ? oTable.getRowBinding()
                    : (typeof oTable.getBinding === "function" ? oTable.getBinding("items") : null);
                if (!oBinding) return;
                if (typeof oBinding.isSuspended === "function" && oBinding.isSuspended() && typeof oBinding.resume === "function") {
                    oBinding.resume();
                } else if (typeof oBinding.refresh === "function") {
                    oBinding.refresh();
                }
            }

        }
    );
});
