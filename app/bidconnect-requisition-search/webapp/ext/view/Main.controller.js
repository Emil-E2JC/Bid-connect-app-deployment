sap.ui.define([
    "sap/fe/core/PageController",
    "sap/m/MessageBox",
    "sap/m/library",
    "sap/ui/core/format/DateFormat",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/PostingSelectionValidator",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/UnsavedChangesGuard"
], function (PageController, MessageBox, mobileLibrary, DateFormat, PostingSelectionValidator, UnsavedChangesGuard) {
    "use strict";

    var ButtonType = mobileLibrary.ButtonType;
    var oDateFormatter = DateFormat.getDateInstance({ pattern: "MM/dd/yyyy" });

       

    return PageController.extend("htr.e0006.bidconnect.requisitionsearch.ext.view.Main", {
        _getText: function (sKey, aArgs) {
            var oBundle = this.getView().getModel("i18n").getResourceBundle();
            return oBundle.getText(sKey, aArgs);
        },
        formatDate: function (sValue) {
            if (!sValue) return "";
            var oDate = new Date(sValue);
            return isNaN(oDate.getTime()) ? sValue : oDateFormatter.format(oDate);
        },

        onInit: function () {
            if (PageController.prototype.onInit) {
                PageController.prototype.onInit.apply(this, arguments);
            }
            this._fnRequisitionDataChanged = function () {
                // Defer list refresh to next event-loop tick so the OData V4 model
                // finishes processing the object-page entity refresh before the list
                // binding fires a new collection read. Without this, the concurrent
                // $batch requests can leave the list binding in a corrupt state (blank rows).
                setTimeout(this.onRefreshRequisitions.bind(this), 0);
            }.bind(this);
            if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
                window.addEventListener("bidconnect:requisition-data-changed", this._fnRequisitionDataChanged);
            }
        },

        onPageReady: function () {
            var oButton = this.byId("create-posting-for-requisitions");
            if (oButton && oButton.setType) {
                oButton.setType(ButtonType.Emphasized);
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

        onRefreshRequisitions: function () {
            var oTable = this.byId("idRequisitionTableUI009");
            if (!oTable) {
                return;
            }
 
            var oBinding = oTable.getRowBinding
                ? oTable.getRowBinding()
                : (oTable.getBinding ? oTable.getBinding("items") : null);

            if (!oBinding) return;
            if (typeof oBinding.isSuspended === "function" && oBinding.isSuspended() && typeof oBinding.resume === "function") {
                oBinding.resume();
            } else if (typeof oBinding.refresh === "function") {
                oBinding.refresh();
            }
        },

        onCreatePostingForSelectedRequisitions: async function () {
            var oTable = this.byId("idRequisitionTableUI009");
            var aContexts = oTable && oTable.getSelectedContexts ? oTable.getSelectedContexts() : [];
            if (!aContexts || aContexts.length === 0) {
                MessageBox.information(this._getText("selectAtLeastOneRequisition"));
                return;
            }

            var aRequisitionIds = aContexts.map(function (oContext) {
                return oContext.getProperty("ID") || oContext.getObject().ID;
            }).filter(Boolean);

            oTable.setBusy(true);
            try {
                var oValidation = await PostingSelectionValidator.validate(
                    this.getView().getModel(),
                    aRequisitionIds
                );
                if (!oValidation || !oValidation.success) {
                    MessageBox.warning(oValidation && oValidation.message || this._getText("requisitionsNotEligible"));
                    return;
                }

                this.getAppComponent().getRouter().navTo("PostingCreateCustomPage", {
                    RequisitionsKey: aRequisitionIds[0],
                    "?query": { RequisitionIDs: aRequisitionIds.join(",") }
                });
            } catch (oError) {
                MessageBox.error(this._getText("unableToValidatePosting") + oError.message);
            } finally {
                oTable.setBusy(false);
            }
        },

        onPressRequisitionRow: async function (oEvent) {
            var oContext = oEvent && (
                oEvent.getParameter("bindingContext") ||
                oEvent.getParameter("rowBindingContext") ||
                oEvent.getParameter("context")
            );
            if (!oContext && oEvent && oEvent.getSource) {
                oContext = oEvent.getSource().getBindingContext();
            }
            if (!oContext) return;

            var sRequisitionKey = oContext.getProperty("ID");
            if (!sRequisitionKey && typeof oContext.requestProperty === "function") {
                sRequisitionKey = await oContext.requestProperty("ID");
            }
            if (!sRequisitionKey) return;

            var oRouter = this.getAppComponent().getRouter();
            return UnsavedChangesGuard.confirmLeave(function () {
                oRouter.navTo("RequisitionsObjectPage", { RequisitionsKey: sRequisitionKey });
            });
        }
    });
});
