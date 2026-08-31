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

    function findInheritedModel(oControl, sName) {
        var oCurrent = oControl;
        while (oCurrent) {
            if (oCurrent.getModel) {
                var oModel = oCurrent.getModel(sName);
                if (oModel) {
                    return oModel;
                }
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

    function updateLocalFeedback(oReviewContext, sFeedback) {
        if (!oReviewContext) {
            return;
        }
        var oJsonModel = oReviewContext.getModel && oReviewContext.getModel();
        var sPath = oReviewContext.getPath && oReviewContext.getPath();
        if (oJsonModel && oJsonModel.setProperty && sPath) {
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

    async function submitFeedback(oReviewContext, oODataModel, bInterested, oSource) {
        if (!oReviewContext || !oODataModel || typeof oODataModel.bindContext !== "function") {
            throw new Error(_getText(oSource, "feedbackServiceNotAvailable"));
        }

        var sBidId = oReviewContext.getProperty("ID");
        if (!sBidId) {
            throw new Error(_getText(oSource, "bidIdNotResolved"));
        }

        var oAction = oODataModel.bindContext("/submitBidFeedback(...)");
        oAction.setParameter("bidId", sBidId);
        oAction.setParameter("interested", bInterested === true);
        await oAction.execute();

        var oResult = oAction.getBoundContext && oAction.getBoundContext();
        var oResultObject = oResult && oResult.getObject ? (oResult.getObject() || {}) : {};
        var sFeedback = oResultObject.feedback || (bInterested ? "Interested" : "Not Interested");
        updateLocalFeedback(oReviewContext, sFeedback);
        return sFeedback;
    }

    function setSelectedCount(oTable) {
        var oUiModel = oTable && oTable.getModel("leaderReviewUi");
        if (!oUiModel) {
            return;
        }
        oUiModel.setProperty("/selectedCount", oTable.getSelectedItems().length);
    }

    async function applySingleFeedback(oEvent, bInterested) {
        var oSource = oEvent.getSource();
        var oContext = getReviewContext(oEvent);
        if (!oContext) {
            MessageBox.error(_getText(oSource, "reviewRowNotResolved"));
            return;
        }

        var oODataModel = findInheritedModel(oSource);
        if (!oODataModel || typeof oODataModel.bindContext !== "function") {
            MessageBox.error(_getText(oSource, "feedbackServiceNotAvailable"));
            return;
        }

        if (oSource.setEnabled) {
            oSource.setEnabled(false);
        }
        MessageToast.show(_getText(oSource, "savingFeedback"));
        try {
            var sFeedback = await submitFeedback(oContext, oODataModel, bInterested, oSource);
            var sBidderName = oContext.getProperty("bidderName") || _getText(oSource, "theBidder");
            MessageToast.show(_getText(oSource, "feedbackRecordedFor", [sFeedback, sBidderName]));
        } catch (oError) {
            MessageBox.error(errorMessage(oError, _getText(oSource, "feedbackCouldNotBeSaved")));
        } finally {
            if (oSource.setEnabled) {
                oSource.setEnabled(true);
            }
        }
    }

    async function applyMassFeedback(oEvent, bInterested) {
        var oSource = oEvent.getSource();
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

        var oODataModel = findInheritedModel(oTable);
        if (!oODataModel || typeof oODataModel.bindContext !== "function") {
            MessageBox.error(_getText(oSource, "feedbackServiceNotAvailable"));
            return;
        }

        var sFeedback = bInterested ? "Interested" : "Not Interested";
        var iSucceeded = 0;
        var aFailures = [];
        MessageToast.show(_getText(oSource, "savingFeedbackForBidders", [aContexts.length]));
        oTable.setBusy(true);
        try {
            for (var i = 0; i < aContexts.length; i += 1) {
                try {
                    await submitFeedback(aContexts[i], oODataModel, bInterested, oSource);
                    iSucceeded += 1;
                } catch (oError) {
                    aFailures.push(errorMessage(oError, _getText(oSource, "feedbackCouldNotBeSaved")));
                }
            }
        } finally {
            oTable.setBusy(false);
            oTable.removeSelections(true);
            setSelectedCount(oTable);
        }

        if (iSucceeded > 0) {
            MessageToast.show(_getText(oSource, "feedbackRecordedForCount", [sFeedback, iSucceeded]));
        }
        if (aFailures.length > 0) {
            MessageBox.error(_getText(oSource, "feedbackUpdatesFailed", [aFailures.length]) + " " + aFailures[0]);
        }
    }

    function downloadBase64(sBase64, sFileName, sMediaType) {
        var sBinary = window.atob(sBase64);
        var aBytes = new Uint8Array(sBinary.length);
        for (var i = 0; i < sBinary.length; i += 1) {
            aBytes[i] = sBinary.charCodeAt(i);
        }
        var oBlob = new Blob([aBytes], { type: sMediaType || "application/octet-stream" });
        var sObjectUrl = URL.createObjectURL(oBlob);
        var oAnchor = document.createElement("a");
        oAnchor.href = sObjectUrl;
        oAnchor.download = sFileName || "resume";
        oAnchor.style.display = "none";
        document.body.appendChild(oAnchor);
        oAnchor.click();
        document.body.removeChild(oAnchor);
        window.setTimeout(function () { URL.revokeObjectURL(sObjectUrl); }, 1000);
    }

    return {
        onToggleMassFeedback: function (oEvent) {
            var oSource = oEvent.getSource();
            var oUiModel = findInheritedModel(oSource, "leaderReviewUi");
            var oTable = findTable(oSource);
            var bMassMode = Boolean(oEvent.getParameter("pressed"));
            if (oUiModel) {
                oUiModel.setProperty("/massMode", bMassMode);
                oUiModel.setProperty("/selectedCount", 0);
            }
            if (oTable) {
                oTable.removeSelections(true);
            }
        },

        onSelectionChange: function (oEvent) {
            setSelectedCount(oEvent.getSource());
        },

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
        },

        onResumePress: async function (oEvent) {
            var oSource = oEvent.getSource();
            var oContext = getReviewContext(oEvent);
            if (!oContext) {
                MessageBox.error(_getText(oSource, "reviewRowNotResolved"));
                return;
            }

            var oODataModel = findInheritedModel(oSource);
            if (!oODataModel || typeof oODataModel.bindContext !== "function") {
                MessageBox.error(_getText(oSource, "resumeServiceNotAvailable"));
                return;
            }

            if (oSource.setBusy) {
                oSource.setBusy(true);
            }
            try {
                var oAction = oODataModel.bindContext("/getLeaderReviewResume(...)");
                oAction.setParameter("bidId", oContext.getProperty("ID"));
                await oAction.execute();
                var oResultContext = oAction.getBoundContext && oAction.getBoundContext();
                var oResult = oResultContext && oResultContext.getObject ? (oResultContext.getObject() || {}) : {};

                if (oResult.contentBase64) {
                    downloadBase64(oResult.contentBase64, oResult.fileName, oResult.mediaType);
                    return;
                }
                if (oResult.url) {
                    window.open(oResult.url, "_blank", "noopener,noreferrer");
                    return;
                }
                MessageBox.error(_getText(oSource, "resumeNotAvailable"));
            } catch (oError) {
                MessageBox.error(errorMessage(oError, _getText(oSource, "resumeDownloadFailed")));
            } finally {
                if (oSource.setBusy) {
                    oSource.setBusy(false);
                }
            }
        }
    };
});
