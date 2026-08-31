sap.ui.define([
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "htr/e0006/bidconnect/candidate/ext/util/UnsavedChangesGuard"
], function (MessageToast, MessageBox, UnsavedChangesGuard) {
    "use strict";

    var MAX_RESUME_BYTES = 1024 * 1024;
    var ALLOWED_EXTENSIONS = ["pdf", "docx"];
    var BID_REFRESH_STORAGE_KEY = "bidconnectCandidateBidRefresh";

    function getView(oController) {
        return oController && (oController._view || (oController.getView && oController.getView()));
    }

    function getResourceBundle(oController) {
        var oView = getView(oController);
        var oModel = oView && oView.getModel("i18n");
        return oModel && oModel.getResourceBundle();
    }

    function getText(oController, sKey, aArgs) {
        var oBundle = getResourceBundle(oController);
        return oBundle ? oBundle.getText(sKey, aArgs) : sKey;
    }

    function getSelectedFile(oUploader) {
        var oDomRef = oUploader && oUploader.getFocusDomRef && oUploader.getFocusDomRef();
        return oDomRef && oDomRef.files && oDomRef.files.length ? oDomRef.files[0] : null;
    }

    function getExtension(sFileName) {
        var aParts = String(sFileName || "").toLowerCase().split(".");
        return aParts.length > 1 ? aParts.pop() : "";
    }


    /**
     * Uploads resume binary to the OData media entity using XMLHttpRequest with CSRF token.
     * Uses relative URL to ensure it routes through the app router (Work Zone compatible).
     */
    function uploadResumeToMediaEntity(oModel, sAttachmentId, oFile, sMediaType) {
        return new Promise(function (resolve, reject) {
            // Use relative service URL — always routes through app router in Work Zone
            var sServiceUrl = oModel.getServiceUrl ? oModel.getServiceUrl() : (oModel.sServiceUrl || "/odata/v4/candidate/");
            // Ensure trailing slash
            if (sServiceUrl && sServiceUrl.charAt(sServiceUrl.length - 1) !== "/") {
                sServiceUrl += "/";
            }
            var sUploadUrl = sServiceUrl + "ResumeAttachments(" + sAttachmentId + ")/content";

            // Fetch CSRF token from the service root (required for CUD operations in production)
            var oTokenRequest = new XMLHttpRequest();
            oTokenRequest.open("HEAD", sServiceUrl, true);
            oTokenRequest.setRequestHeader("X-CSRF-Token", "Fetch");
            oTokenRequest.onload = function () {
                var sCsrfToken = oTokenRequest.getResponseHeader("X-CSRF-Token") || "";
                performUpload(sUploadUrl, oFile, sMediaType, sCsrfToken, resolve, reject);
            };
            oTokenRequest.onerror = function () {
                // Token fetch failed — try upload without token (local dev)
                performUpload(sUploadUrl, oFile, sMediaType, "", resolve, reject);
            };
            oTokenRequest.send();
        });
    }

    function performUpload(sUrl, oFile, sMediaType, sCsrfToken, resolve, reject) {
        var oXhr = new XMLHttpRequest();
        oXhr.open("PUT", sUrl, true);
        oXhr.setRequestHeader("Content-Type", sMediaType || "application/octet-stream");
        if (sCsrfToken) {
            oXhr.setRequestHeader("X-CSRF-Token", sCsrfToken);
        }
        oXhr.onload = function () {
            if (oXhr.status >= 200 && oXhr.status < 300) {
                resolve();
            } else {
                reject(new Error("Upload returned status " + oXhr.status + ": " + oXhr.statusText));
            }
        };
        oXhr.onerror = function () {
            reject(new Error("Network error during resume upload"));
        };
        oXhr.send(oFile);
    }


    function finishSuccessfulSubmission(oController, oResult) {
        UnsavedChangesGuard.deactivate("bid-submission");
        setBidEditMode(oController, false);
        // Reset OData model pending changes to prevent data-loss dialog on navigation
        var oView = getView(oController);
        var oModel = oView && oView.getModel();
        if (oModel && oModel.resetChanges) {
            oModel.resetChanges();
        }
        navigateBackToPostingList(oController);
        notifyBidChanged({ refreshActivePostings: true, refreshBidHistory: true });
        MessageToast.show(oResult.message || getText(oController, "bidSubmittedSuccess"));
    }


    function notifyBidChanged(oDetail) {
        if (typeof window !== "undefined" && window.sessionStorage) {
            try { window.sessionStorage.setItem(BID_REFRESH_STORAGE_KEY, String(Date.now())); } catch (oError) { /* best effort */ }
        }
        if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
            window.dispatchEvent(new CustomEvent("bidconnect:candidate-bid-changed", {
                detail: oDetail || { refreshActivePostings: true }
            }));
        }
    }

    function resetUploader(oView, oUploader) {
        if (oUploader) {
            oUploader.clear();
            oUploader.data("resumeFileSize", 0);
            oUploader.data("resumeMediaType", "");
            oUploader.setValueState("None");
        }
        // Clear stored file reference
        var oUiModel = oView && oView.getModel("candidateUi");
        if (oUiModel) {
            oUiModel.setProperty("/resumeFile", null);
        }
        var oText = oView && oView.byId("idSelectedFileName");
        if (oText) {
            oText.setText(getText({ getView: function () { return oView; } }, "noFileSelected"));
        }
    }

    function setBidEditMode(oController, bEditMode) {
        var oView = getView(oController);
        var oUiModel = oView && oView.getModel("candidateUi");
        if (oUiModel) {
            oUiModel.setProperty("/bidEditMode", Boolean(bEditMode));
            if (bEditMode) {
                oUiModel.setProperty("/aRightsClaimed", false);
            }
        }
        if (bEditMode) {
            UnsavedChangesGuard.activate("bid-submission", getText(oController, "bidSubmissionGuardLabel"));
        } else {
            UnsavedChangesGuard.deactivate("bid-submission");
        }
    }

    function navigateBackToPostingList(oController) {
        var oView = getView(oController);
        var oPageController = oView && oView.getController ? oView.getController() : null;
        var oAppComponent = oController && oController.getAppComponent
            ? oController.getAppComponent()
            : (oPageController && oPageController.getAppComponent ? oPageController.getAppComponent() : null);
        var oRouter = oAppComponent && oAppComponent.getRouter ? oAppComponent.getRouter() : null;
        if (oRouter) {
            oRouter.navTo("PostingsMain", {}, true);
            return;
        }
        if (typeof window !== "undefined" && window.history && window.history.back) {
            window.history.back();
        }
    }

    async function withdrawBidById(oController, oModel, sBidId) {
        if (!sBidId) {
            MessageBox.error(getText(oController, "noBidFoundForPosting"));
            return;
        }

        var oView = getView(oController);
        MessageBox.confirm(getText(oController, "withdrawBidConfirm"), {
            title: getText(oController, "withdrawBidTitle"),
            onClose: async function (sAction) {
                if (sAction !== MessageBox.Action.OK) return;

                var oOperation = oModel.bindContext("/withdrawBid(...)");
                oOperation.setParameter("bidId", sBidId);
                var oPage = oView && oView.byId("page");
                var oBusyControl = oPage || oView;
                if (oBusyControl) oBusyControl.setBusy(true);

                try {
                    await oOperation.execute();
                    var oResult = oOperation.getBoundContext().getObject();
                    if (oResult && oResult.success) {
                        setBidEditMode(oController, false);
                        navigateBackToPostingList(oController);
                        notifyBidChanged({ refreshActivePostings: true, refreshBidHistory: true });
                        MessageToast.show(oResult.message || getText(oController, "bidWithdrawnSuccess"));
                    } else {
                        MessageBox.error(oResult && oResult.message ? oResult.message : getText(oController, "withdrawBidFailed"));
                    }
                } catch (oError) {
                    MessageBox.error(getText(oController, "withdrawFailed") + oError.message);
                } finally {
                    if (oBusyControl) oBusyControl.setBusy(false);
                }
            }
        });
    }

    return {
        onPressInterestedYes: async function (oContext) {
            if (!oContext) {
                MessageToast.show(getText(this, "noPostingContext"));
                return;
            }

            var sPostingId = oContext.getObject().ID;
            var oModel = oContext.getModel();
            var oView = getView(this);
            var oPage = oView && oView.byId("page");
            var oBusyControl = oPage || oView;
            var oOperation = oModel.bindContext("/canSubmitBid(...)");
            oOperation.setParameter("postingId", sPostingId);

            if (oBusyControl) oBusyControl.setBusy(true);

            try {
                await oOperation.execute();
                var oResult = oOperation.getBoundContext().getObject();
                if (oResult && oResult.canSubmit) {
                    setBidEditMode(this, true);
                } else {
                    MessageBox.information(oResult && oResult.reason ? oResult.reason : getText(this, "postingNotAvailable"));
                }
            } catch (oError) {
                MessageBox.error(getText(this, "unableToStartSubmission") + oError.message);
            } finally {
                if (oBusyControl) oBusyControl.setBusy(false);
            }
        },

        onPressInterestedNo: function () {
            setBidEditMode(this, false);
            navigateBackToPostingList(this);
        },

        onPressWithdrawCurrentBid: function (oContext) {
            if (!oContext) {
                MessageToast.show(getText(this, "noPostingContext"));
                return;
            }
            var oView = getView(this);
            var oUiModel = oView && oView.getModel("candidateUi");
            var sBidId = oUiModel && oUiModel.getProperty("/currentUserBidId");
            withdrawBidById(this, oContext.getModel(), sBidId);
        },

        onResumeFileChange: function (oEvent) {
            var oView = getView(this);
            var oUploader = oEvent.getSource();
            var aFiles = oEvent.getParameter("files") || [];
            var oFile = aFiles[0] || getSelectedFile(oUploader);
            var sFileName = oFile ? oFile.name : (oEvent.getParameter("newValue") || "");
            var iFileSize = oFile ? Number(oFile.size || 0) : 0;

            if (sFileName && ALLOWED_EXTENSIONS.indexOf(getExtension(sFileName)) === -1) {
                resetUploader(oView, oUploader);
                MessageBox.error(getText(this, "resumeTypeMismatch"));
                return;
            }
            if (iFileSize > MAX_RESUME_BYTES) {
                resetUploader(oView, oUploader);
                MessageBox.error(getText(this, "resumeSizeExceeded"));
                return;
            }

            // Store the File object in the UI model for reliable access at submit time
            var oUiModel = oView && oView.getModel("candidateUi");
            if (oUiModel) {
                oUiModel.setProperty("/resumeFile", oFile || null);
            }

            oUploader.data("resumeFileSize", iFileSize);
            oUploader.data("resumeMediaType", oFile && oFile.type ? oFile.type : "");
            oUploader.setValueState("None");

            var oText = oView && oView.byId("idSelectedFileName");
            if (oText) {
                oText.setText(sFileName || getText(this, "noFileSelected"));
            }
        },

        onResumeFileSizeExceed: function (oEvent) {
            resetUploader(getView(this), oEvent.getSource());
            MessageBox.error(getText(this, "resumeSizeExceeded"));
        },

        onResumeTypeMismatch: function (oEvent) {
            resetUploader(getView(this), oEvent.getSource());
            MessageBox.error(getText(this, "resumeTypeMismatch"));
        },

        onPressSubmitBid: async function (oContext) {
            if (!oContext) {
                MessageToast.show(getText(this, "noPostingContext"));
                return;
            }

            var oData = oContext.getObject();
            var sPostingId = oData.ID;
            if (!sPostingId) {
                MessageBox.error(getText(this, "missingPostingId"));
                return;
            }

            var oView = getView(this);
             var oFileUploader = oView && oView.byId(oView.getId()+"--fe::CustomSubSection::ResumeUploadFacetSection--idResumeUploader");
             var oCandidateUi = oView && oView.getModel("candidateUi");

            // Get file from UI model (stored during onResumeFileChange)
            var oFile = oCandidateUi && oCandidateUi.getProperty("/resumeFile");
            // Fallback: try DOM
            if (!oFile) {
                oFile = getSelectedFile(oFileUploader);
            }
            var sResumeFileName = oFile ? oFile.name : (oFileUploader ? oFileUploader.getValue() : "");
            var iResumeFileSize = oFile ? Number(oFile.size || 0) : Number(oFileUploader && oFileUploader.data("resumeFileSize") || 0);
            var sResumeMediaType = oFile ? (oFile.type || "") : String(oFileUploader && oFileUploader.data("resumeMediaType") || "");
            var bARightsClaimed = Boolean(oCandidateUi && oCandidateUi.getProperty("/aRightsClaimed"));

            if (sResumeFileName && ALLOWED_EXTENSIONS.indexOf(getExtension(sResumeFileName)) === -1) {
                MessageBox.error(getText(this, "resumeTypeMismatch"));
                return;
            }
            if (sResumeFileName && (iResumeFileSize <= 0 || iResumeFileSize > MAX_RESUME_BYTES)) {
                MessageBox.error(getText(this, "resumeSizeExceeded"));
                return;
            }

            var sConfirmMessage = getText(this, "submitBidConfirm") +
                "\n\n" + getText(this, "aRightsClaimed") + " " + (bARightsClaimed ? getText(this, "yes") : getText(this, "no")) +
                (sResumeFileName ? "\n" + getText(this, "resume") + " " + sResumeFileName : "\n" + getText(this, "noResumeAttached"));

            var that = this;
            var oFileForUpload = oFile; // capture file reference for async upload
            MessageBox.confirm(sConfirmMessage, {
                title: getText(this, "confirmBidSubmissionTitle"),
                onClose: async function (sAction) {
                    if (sAction !== MessageBox.Action.OK) return;

                    var oModel = oContext.getModel();
                    var oOperation = oModel.bindContext("/submitBid(...)");
                    oOperation.setParameter("postingId", sPostingId);
                    oOperation.setParameter("resumeFileName", sResumeFileName);
                    oOperation.setParameter("resumeFileSize", iResumeFileSize);
                    oOperation.setParameter("resumeMediaType", sResumeMediaType);
                    oOperation.setParameter("aRightsClaimed", bARightsClaimed);

                    var oPage = oView && oView.byId("page");
                    var oBusyControl = oPage || oView;
                    if (oBusyControl) oBusyControl.setBusy(true);

                    try {
                        await oOperation.execute();
                        var oResult = oOperation.getBoundContext().getObject();
                        if (oResult && oResult.success) {
                            // Upload file binary to media entity via PUT with CSRF token
                            if (oFileForUpload && oResult.resumeAttachmentId) {
                                try {
                                    await uploadResumeToMediaEntity(oModel, oResult.resumeAttachmentId, oFileForUpload, sResumeMediaType);
                                } catch (oUploadError) {
                                    // Bid submitted OK; resume upload failed — non-blocking
                                    jQuery.sap.log.error("Resume upload failed:", oUploadError.message);
                                }
                            }
                            finishSuccessfulSubmission(that, oResult);
                        } else {
                            MessageBox.error(oResult && oResult.message ? oResult.message : getText(that, "bidSubmissionFailed"));
                        }
                    } catch (oError) {
                        MessageBox.error(getText(that, "submissionFailed") + oError.message);
                    } finally {
                        if (oBusyControl) oBusyControl.setBusy(false);
                    }
                }
            });
        },

        onPressWithdrawBid: function (oContext) {
            if (!oContext) {
                MessageToast.show(getText(this, "noBidContext"));
                return;
            }
            withdrawBidById(this, oContext.getModel(), oContext.getObject().ID);
        },

        onResumeDownloadPress: function () {
            var oView = getView(this);
            var oUiModel = oView && oView.getModel("candidateUi");
            var sBidId = oUiModel && oUiModel.getProperty("/currentUserBidId");
            if (!sBidId) return;

            // Build the media content URL for download
            var oModel = oView && oView.getModel();
            var sServiceUrl = oModel && (oModel.getServiceUrl ? oModel.getServiceUrl() : oModel.sServiceUrl) || "/odata/v4/candidate/";
            if (sServiceUrl.charAt(sServiceUrl.length - 1) !== "/") { sServiceUrl += "/"; }

            // Navigate to Bids(bidId)/resume/content — triggers media download from OpenText
            var sUrl = sServiceUrl + "Bids(" + sBidId + ")/resume/content";
            window.open(sUrl, "_blank");
        },

        onPressBack: function () {
            var oController = this;
            UnsavedChangesGuard.confirmLeave(function () {
                navigateBackToPostingList(oController);
            });
        }
    };
});
