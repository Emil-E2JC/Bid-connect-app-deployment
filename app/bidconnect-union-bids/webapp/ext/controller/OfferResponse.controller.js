sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel"
], function (Controller, JSONModel) {
    "use strict";

    return Controller.extend("htr.e0006.bidconnect.candidate.ext.controller.OfferResponse", {

        onInit: function () {
            var oModel = new JSONModel({
                isProcessing: true,
                showSuccess: false,
                showError: false,
                showAlreadyProcessed: false,
                successTitle: "",
                successMessage: "",
                errorMessage: "",
                alreadyProcessedMessage: ""
            });
            this.getView().setModel(oModel, "offerResponse");

            // Get token from URL hash query parameters
            var oRouter = this.getOwnerComponent().getRouter();
            var oRoute = oRouter.getRoute("OfferResponse");
            if (oRoute) {
                oRoute.attachPatternMatched(this._onRouteMatched, this);
            }
        },

        _getText: function (sKey, aArgs) {
            var oBundle = this.getView().getModel("i18n").getResourceBundle();
            return oBundle.getText(sKey, aArgs);
        },

        _onRouteMatched: function (oEvent) {
            var oArgs = oEvent.getParameter("arguments");
            var oQuery = oArgs["?query"] || {};
            var sToken = oQuery.token ? decodeURIComponent(oQuery.token) : "";

            if (!sToken) {
                this._showError(this._getText("offerNoToken"));
                return;
            }

            this._processOfferResponse(sToken);
        },

        _processOfferResponse: async function (sToken) {
            var oModel = this.getView().getModel("offerResponse");
            oModel.setProperty("/isProcessing", true);
            oModel.setProperty("/showSuccess", false);
            oModel.setProperty("/showError", false);
            oModel.setProperty("/showAlreadyProcessed", false);

            var oManifest = this.getOwnerComponent().getManifestEntry("/sap.app/dataSources/workflowService");
            var sBaseUri = (oManifest && oManifest.uri || "/api/workflow/").replace(/\/+$/, "");
            var sUrl = sBaseUri + "/offerResponse(token='" + encodeURIComponent(sToken) + "')";

            try {
                var oResponse = await fetch(sUrl, {
                    method: "GET",
                    headers: { "Accept": "application/json" }
                });

                if (!oResponse.ok) {
                    var oErrData;
                    try {
                        oErrData = await oResponse.json();
                    } catch (e) {
                        throw new Error("HTTP " + oResponse.status + ": " + oResponse.statusText);
                    }
                    throw new Error(oErrData.error && oErrData.error.message || "HTTP " + oResponse.status);
                }

                var oData = await oResponse.json();
                var oResult = oData.value || oData;
                oModel.setProperty("/isProcessing", false);

                if (oResult.success) {
                    var bAccepted = oResult.awardStatus === "Accepted" || oResult.bidDisposition === "Awarded";
                    oModel.setProperty("/showSuccess", true);
                    oModel.setProperty("/successTitle", bAccepted ? this._getText("offerAccepted") : this._getText("offerDeclined"));
                    oModel.setProperty("/successMessage", oResult.message || this._getText("offerResponseRecorded"));
                } else {
                    oModel.setProperty("/showAlreadyProcessed", true);
                    oModel.setProperty("/alreadyProcessedMessage", oResult.message || this._getText("offerAlreadyProcessed"));
                }
            } catch (oError) {
                this._showError(oError.message || this._getText("offerUnexpectedError"));
            }
        },

        _showError: function (sMessage) {
            var oModel = this.getView().getModel("offerResponse");
            oModel.setProperty("/isProcessing", false);
            oModel.setProperty("/showError", true);
            oModel.setProperty("/errorMessage", sMessage);
        }

    });
});
