sap.ui.define([
    "sap/m/MessageBox",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator"
], function (MessageBox, Filter, FilterOperator) {
    "use strict";

    var BID_TABLE_ID = "htr.e0006.bidconnect.requisitionsearch::RequisitionsObjectPage--fe::CustomSubSection::BidLists--BidListTable";
    var EMPTY_UUID = "00000000-0000-0000-0000-000000000000";

    function refreshBidTable(oHandlerContext, sPostingKey) {
        var oTable = oHandlerContext._view.byId(BID_TABLE_ID);
        if (!oTable) return;

        var oFilter = new Filter({
            filters: [
                new Filter("posting_ID", FilterOperator.EQ, sPostingKey || EMPTY_UUID),
                new Filter("isDeleted", FilterOperator.EQ, false)
            ],
            and: true
        });

        // Fiori elements macro tables rebuild their collection binding during rebind.
        // Prefer rebind so the selected Posting is picked up by the table's
        // onBeforeRebind handler instead of mutating a stale inner binding.
        if (typeof oTable.rebind === "function") {
            oTable.rebind();
            return;
        }

        var oBinding = typeof oTable.getRowBinding === "function"
            ? oTable.getRowBinding()
            : (oTable.getBinding && (oTable.getBinding("items") || oTable.getBinding("rows")));
        if (oBinding && typeof oBinding.filter === "function") {
            oBinding.filter([oFilter]);
            if (typeof oBinding.refresh === "function") {
                oBinding.refresh();
            }
        }
    }

    return {
        onPostingSelectionChange: function (oEvent) {
            var aContexts = oEvent.getParameter("selectedContext") || [];
            var oContext = Array.isArray(aContexts) ? aContexts[0] : aContexts;

            var oModel = this.editFlow.getAppComponent().getModel("postingBids");
            if (!oModel) return;

            if (!oContext) {
                oModel.setProperty("/postingKey", "");
                oModel.setProperty("/postingId", "");
                oModel.setProperty("/postingStatus", "");
                refreshBidTable(this, "");
                return;
            }

            var oData = oContext.getObject();
            var sPostingKey = (oData.posting && oData.posting.ID) || oData.posting_ID || oData.ID || "";
            var sPostingId = (oData.posting && oData.posting.postingId) || oData.postingId || "";
            var sPostingStatus = (oData.posting && oData.posting.status) || oData.status || "";

            oModel.setProperty("/postingKey", sPostingKey);
            oModel.setProperty("/postingId", sPostingId);
            oModel.setProperty("/postingStatus", sPostingStatus);

            refreshBidTable(this, sPostingKey);
        },

        onPostingRowPress: function (oEvent) {
            var oContext = oEvent.getParameter("bindingContext") || oEvent.getParameter("context");
            if (!oContext) return;

            var oData = oContext.getObject();
            var sPostingKey = (oData.posting && oData.posting.ID) || oData.posting_ID || oData.ID || "";
            var oViewContext = this._view.getBindingContext();
            var sRequisitionKey = oViewContext && oViewContext.getProperty("ID") || "";

            if (!sPostingKey || !sRequisitionKey) {
                MessageBox.error("The selected Posting or Requisition could not be resolved.");
                return;
            }

            this.getRouting().navigateToRoute("Requisitions_postingsObjectPage", {
                RequisitionsKey: sRequisitionKey,
                postingsKey: sPostingKey
            });
        },

        isPostingDetailsEnabled: function (oBindingContext, aSelectedContexts) {
            return Array.isArray(aSelectedContexts) && aSelectedContexts.length === 1;
        },

        onPressPostingDetails: function (oContext, aSelectedContexts) {
            var oSelected = Array.isArray(aSelectedContexts) && aSelectedContexts.length === 1
                ? aSelectedContexts[0] : null;
            if (!oSelected) {
                MessageBox.information("Select one Posting and choose Details.");
                return;
            }

            var oData = oSelected.getObject();
            var sPostingKey = (oData.posting && oData.posting.ID) || oData.posting_ID || oData.ID || "";
            var oViewContext = this._view.getBindingContext();
            var sRequisitionKey = oViewContext && oViewContext.getProperty("ID") || "";

            if (!sPostingKey || !sRequisitionKey) {
                MessageBox.error("The selected Posting or Requisition could not be resolved.");
                return;
            }

            this.getRouting().navigateToRoute("Requisitions_postingsObjectPage", {
                RequisitionsKey: sRequisitionKey,
                postingsKey: sPostingKey
            });
        }
    };
});
