sap.ui.define([
    "sap/m/MessageBox",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/PostingSelectionValidator"
], function (MessageBox, PostingSelectionValidator) {
    "use strict";

    function _getText(oView, sKey, aArgs) {
        var oModel = oView && oView.getModel("i18n");
        var oBundle = oModel && oModel.getResourceBundle();
        return oBundle ? oBundle.getText(sKey, aArgs) : sKey;
    }

    return {
        onPressRowBidTable: function () {
            // Reserved for future row-level bid actions.
        },

        onPressBidList: function (oContext) {
            var sRequisitionId = oContext && oContext.getProperty("ID");
            if (!sRequisitionId) {
                var oView = this._view || (this.getView && this.getView());
                MessageBox.error(_getText(oView, "noRequisitionSelected"));
                return;
            }

            this.getRouting().navigateToRoute("BidDetailCustomPage", {
                RequisitionsKey: sRequisitionId
            });
        },

        onPressCreatePosting: async function (oContext) {
            var oRequisitionData = oContext && oContext.getObject();
            var oView = this._view || (this.getView && this.getView());
            if (!oRequisitionData || !oRequisitionData.ID) {
                MessageBox.error(_getText(oView, "noRequisitionSelected"));
                return;
            }

            var oObjectPage = oView && oView.byId(oView.getId() + "--fe::ObjectPage");
            var oBusyControl = oObjectPage || oView;
            if (oBusyControl && typeof oBusyControl.setBusy === "function") {
                oBusyControl.setBusy(true);
            }
            try {
                var oValidation = await PostingSelectionValidator.validate(
                    oContext.getModel(),
                    [oRequisitionData.ID]
                );
                if (!oValidation || !oValidation.success) {
                    MessageBox.warning(
                        oValidation && oValidation.message ||
                        _getText(oView, "requisitionNotEligibleForPosting")
                    );
                    return;
                }

                var oComponent = this.editFlow.getAppComponent();
                oComponent.getRouter().navTo("PostingCreateCustomPage", {
                    RequisitionsKey: oRequisitionData.ID,
                    "?query": { RequisitionIDs: oRequisitionData.ID }
                });
            } catch (oError) {
                MessageBox.error(_getText(oView, "unableToValidatePosting") + oError.message);
            } finally {
                if (oBusyControl && typeof oBusyControl.setBusy === "function") {
                    oBusyControl.setBusy(false);
                }
            }
        }
    };
});
