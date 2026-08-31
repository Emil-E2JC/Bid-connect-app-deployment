sap.ui.define([
    "sap/m/MessageToast",
    "sap/m/MessageBox"
], function (MessageToast, MessageBox) {
    "use strict";

    function _getText(oControl, sKey, aArgs) {
        var oCurrent = oControl;
        while (oCurrent) {
            if (oCurrent.getModel) {
                var oModel = oCurrent.getModel("i18n");
                if (oModel) {
                    return oModel.getResourceBundle().getText(sKey, aArgs);
                }
            }
            oCurrent = oCurrent.getParent && oCurrent.getParent();
        }
        return sKey;
    }

    function findTable(oControl) {
        var oCurrent = oControl;
        while (oCurrent) {
            if (oCurrent.isA && oCurrent.isA("sap.m.Table")) {
                return oCurrent;
            }
            oCurrent = oCurrent.getParent && oCurrent.getParent();
        }
        return null;
    }

    function findReviewContext(oControl) {
        var oCurrent = oControl;
        while (oCurrent) {
            if (oCurrent.getBindingContext) {
                var oContext = oCurrent.getBindingContext("leaderReview");
                if (oContext) {
                    return oContext;
                }
            }
            oCurrent = oCurrent.getParent && oCurrent.getParent();
        }
        return null;
    }

    function getReviewContext(oEvent) {
        var oSource = oEvent && oEvent.getSource ? oEvent.getSource() : null;
        var oContext = findReviewContext(oSource);
        if (oContext) {
            return oContext;
        }
        var oListItem = oEvent && oEvent.getParameter ? oEvent.getParameter("listItem") : null;
        return findReviewContext(oListItem);
    }

    function getDefaultODataModel(oControl) {
        var oCurrent = oControl;
        while (oCurrent) {
            if (oCurrent.getModel) {
                var oModel = oCurrent.getModel();
                if (oModel && typeof oModel.bindContext === "function") {
                    return oModel;
                }
            }
            oCurrent = oCurrent.getParent && oCurrent.getParent();
        }
        return null;
    }

    function getBidId(oContext) {
        if (!oContext) {
            return "";
        }
        var sId = "";
        if (typeof oContext.getProperty === "function") {
            sId = oContext.getProperty("ID") || "";
        }
        if (!sId && typeof oContext.getObject === "function") {
            var oRow = oContext.getObject() || {};
            sId = oRow.ID || "";
        }
        return sId;
    }

    function getBidderName(oContext, oSource) {
        var sFallback = _getText(oSource, "theBidder");
        if (!oContext) {
            return sFallback;
        }
        if (typeof oContext.getProperty === "function") {
            return oContext.getProperty("bidderName") || sFallback;
        }
        var oRow = typeof oContext.getObject === "function" ? (oContext.getObject() || {}) : {};
        return oRow.bidderName || sFallback;
    }

    function updateLocalFeedback(oContext, sFeedback) {
        if (!oContext) {
            return;
        }
        var oJsonModel = oContext.getModel && oContext.getModel();
        var sPath = oContext.getPath && oContext.getPath();
        if (oJsonModel && typeof oJsonModel.setProperty === "function" && sPath) {
            oJsonModel.setProperty(sPath + "/leaderFeedback", sFeedback);
            if (typeof oJsonModel.checkUpdate === "function") {
                oJsonModel.checkUpdate(true);
            }
        }
    }

    function errorMessage(oError, sFallback) {
        if (!oError) {
            return sFallback;
        }
        if (oError.cause && oError.cause.message) {
            return oError.cause.message;
        }
        if (oError.error && oError.error.message) {
            return typeof oError.error.message === "string"
                ? oError.error.message
                : (oError.error.message.value || sFallback);
        }
        return oError.message || sFallback;
    }

    async function submitFeedback(oContext, oModel, bInterested, oSource) {
        var sBidId = getBidId(oContext);
        if (!sBidId) {
            throw new Error(_getText(oSource, "bidIdNotResolved"));
        }
        if (!oModel || typeof oModel.bindContext !== "function") {
            throw new Error(_getText(oSource, "feedbackServiceNotAvailable"));
        }

        var oOperation = oModel.bindContext("/submitBidFeedback(...)");
        oOperation.setParameter("bidId", sBidId);
        oOperation.setParameter("interested", bInterested === true);
        await oOperation.execute();

        var oResultContext = oOperation.getBoundContext && oOperation.getBoundContext();
        var oResult = oResultContext && oResultContext.getObject ? (oResultContext.getObject() || {}) : {};
        var sFeedback = oResult.feedback || (bInterested ? "Interested" : "Not Interested");
        updateLocalFeedback(oContext, sFeedback);
        return sFeedback;
    }

    async function applySingleFeedback(oEvent, bInterested) {
        var oSource = oEvent && oEvent.getSource ? oEvent.getSource() : null;
        var oContext = getReviewContext(oEvent);
        if (!oSource || !oContext) {
            MessageBox.error(_getText(oSource, "reviewRowNotResolved"));
            return;
        }

        var oModel = getDefaultODataModel(oSource);
        if (!oModel) {
            MessageBox.error(_getText(oSource, "feedbackServiceNotAvailable"));
            return;
        }

        if (typeof oSource.setEnabled === "function") {
            oSource.setEnabled(false);
        }
        MessageToast.show(_getText(oSource, "savingFeedback"));
        try {
            var sFeedback = await submitFeedback(oContext, oModel, bInterested, oSource);
            MessageToast.show(_getText(oSource, "feedbackRecordedFor", [sFeedback, getBidderName(oContext, oSource)]));
        } catch (oError) {
            MessageBox.error(errorMessage(oError, _getText(oSource, "feedbackCouldNotBeSaved")));
        } finally {
            if (typeof oSource.setEnabled === "function") {
                oSource.setEnabled(true);
            }
        }
    }

    async function applyMassFeedback(oEvent, bInterested) {
        var oSource = oEvent && oEvent.getSource ? oEvent.getSource() : null;
        var oTable = findTable(oSource);
        if (!oTable) {
            MessageBox.error(_getText(oSource, "reviewTableNotFound"));
            return;
        }

        var aContexts = oTable.getSelectedItems()
            .map(function (oItem) { return findReviewContext(oItem); })
            .filter(Boolean);
        if (aContexts.length === 0) {
            MessageToast.show(_getText(oSource, "selectBiddersFirst"));
            return;
        }

        var oModel = getDefaultODataModel(oTable);
        if (!oModel) {
            MessageBox.error(_getText(oSource, "feedbackServiceNotAvailable"));
            return;
        }

        var sFeedbackLabel = bInterested ? "Interested" : "Not Interested";
        var iSucceeded = 0;
        var aFailures = [];
        MessageToast.show(_getText(oSource, "savingFeedbackForBidders", [aContexts.length]));
        oTable.setBusy(true);
        try {
            for (var i = 0; i < aContexts.length; i += 1) {
                try {
                    await submitFeedback(aContexts[i], oModel, bInterested, oSource);
                    iSucceeded += 1;
                } catch (oError) {
                    aFailures.push(errorMessage(oError, _getText(oSource, "feedbackCouldNotBeSaved")));
                }
            }
        } finally {
            oTable.setBusy(false);
            oTable.removeSelections(true);
        }

        if (iSucceeded > 0) {
            MessageToast.show(_getText(oSource, "feedbackRecordedForCount", [sFeedbackLabel, iSucceeded]));
        }
        if (aFailures.length > 0) {
            MessageBox.error(_getText(oSource, "feedbackUpdatesFailed", [aFailures.length]) + " " + aFailures[0]);
        }
    }

    return {
        onInterested: function (oEvent) {
            return applySingleFeedback(oEvent, true);
        },

        onNotInterested: function (oEvent) {
            return applySingleFeedback(oEvent, false);
        },

        onMassInterested: function (oEvent) {
            return applyMassFeedback(oEvent, true);
        },

        onMassNotInterested: function (oEvent) {
            return applyMassFeedback(oEvent, false);
        }
    };
});
