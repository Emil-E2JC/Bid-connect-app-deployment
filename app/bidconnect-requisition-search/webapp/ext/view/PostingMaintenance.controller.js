sap.ui.define([
    "sap/fe/core/PageController",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/FlexibleColumnLayoutState",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/UnsavedChangesGuard"
], function (PageController, JSONModel, MessageBox, Filter, FilterOperator, FlexibleColumnLayoutState, UnsavedChangesGuard) {
    "use strict";

    function padDatePart(iValue) {
        return String(iValue).padStart(2, "0");
    }

    function formatLocalDate(oDate) {
        return [
            oDate.getFullYear(),
            padDatePart(oDate.getMonth() + 1),
            padDatePart(oDate.getDate())
        ].join("-");
    }

    function parseDateOnly(sDate) {
        var aParts = String(sDate || "").split("-").map(Number);
        if (aParts.length !== 3 || aParts.some(function (iPart) { return !Number.isFinite(iPart); })) {
            return null;
        }
        return new Date(aParts[0], aParts[1] - 1, aParts[2]);
    }

    function addDays(sDate, iDays) {
        var oDate = parseDateOnly(sDate) || new Date();
        oDate.setDate(oDate.getDate() + iDays);
        return formatLocalDate(oDate);
    }

    function today() {
        return formatLocalDate(new Date());
    }

    function yesNo(vValue) {
        return vValue === true ? "Yes" : (vValue === false ? "No" : "");
    }

    function codeAndDescription(sCode, sDescription) {
        if (sCode && sDescription) {
            return sCode + " - " + sDescription;
        }
        return sCode || sDescription || "";
    }

    function bidderName(oEmployee) {
        if (!oEmployee) {
            return "";
        }
        var sFirstName = oEmployee.legalFirstName || "";
        return [sFirstName, oEmployee.legalLastName || ""].filter(Boolean).join(" ");
    }

    function displayDate(vDate) {
        if (!vDate) {
            return "";
        }
        var oDate = new Date(vDate.length === 10 ? vDate + "T00:00:00" : vDate);
        if (isNaN(oDate.getTime())) return String(vDate).slice(0, 10);
        var mm = String(oDate.getMonth() + 1).padStart(2, "0");
        var dd = String(oDate.getDate()).padStart(2, "0");
        return mm + "/" + dd + "/" + oDate.getFullYear();
    }

    return PageController.extend("htr.e0006.bidconnect.requisitionsearch.ext.view.PostingMaintenance", {
        onInit: function () {
            PageController.prototype.onInit.apply(this, arguments);
            this.getView().setModel(new JSONModel({}), "posting");
            FlexibleColumnLayoutState.initialize(this);

            var oRouter = this.getAppComponent().getRouter();
            var oOwnerComponent = this.getOwnerComponent && this.getOwnerComponent();
            var sOwnerId = oOwnerComponent && oOwnerComponent.getId ? oOwnerComponent.getId() : "";
            var bCreateTarget = sOwnerId.indexOf("PostingCreateCustomPage") >= 0;
            var bUpdateTarget = sOwnerId.indexOf("PostingMaintenanceCustomPage") >= 0;

            if (bCreateTarget) {
                oRouter.getRoute("PostingCreateCustomPage").attachPatternMatched(this._onCreateRouteMatched, this);
            } else if (bUpdateTarget) {
                oRouter.getRoute("Requisitions_postingsObjectPage").attachPatternMatched(this._onUpdateRouteMatched, this);
            } else {
                oRouter.getRoute("PostingCreateCustomPage").attachPatternMatched(this._onCreateRouteMatched, this);
                oRouter.getRoute("Requisitions_postingsObjectPage").attachPatternMatched(this._onUpdateRouteMatched, this);
            }
        },

        _initialData: function (sMode) {
            var sToday = today();
            return {
                busy: true,
                mode: sMode,
                isEditMode: sMode === "create",
                modeLabel: sMode === "create" ? "New Posting" : "Existing Posting",
                pageTitle: sMode === "create" ? "Posting Details - New Posting" : "Posting Details",
                actionText: sMode === "create" ? "Create Posting" : "Update Posting",
                requisitionKey: "",
                requisitionKeys: [],
                requisitionKeysCsv: "",
                requisitionCount: 0,
                postingKey: "",
                postingId: "",
                postingStatus: "",
                requisitionId: "",
                requisitionDisplay: "",
                requisitionStatus: "",
                approvalStatus: "",
                jobTitle: "",
                jobCodeDisplay: "",
                headquarters: "",
                headquartersDisplay: "",
                location: "",
                hiringLeader: "",
                bidUnitDisplay: "",
                bidCode: "",
                laborAgreementDept: "",
                classALicenseText: "",
                overDriverVehicleRatio: "",
                gasPoolDrugTestText: "",
                promoDemoArea: "",
                pointOfAssembly: "",
                postingStartDate: sToday,
                postingEndDate: addDays(sToday, 7),
                minimumPostingEndDate: addDays(sToday, 7),
                postingDescription: "",
                qualificationsSummary: "",
                associatedBids: [],
                associatedBidCount: 0,
                bidsBusy: false
            };
        },

        _onCreateRouteMatched: async function (oEvent) {
            var oArguments = oEvent.getParameter("arguments");
            var oQuery = oArguments["?query"] || {};
            var aRequisitionKeys = String(oQuery.RequisitionIDs || oArguments.RequisitionsKey || "")
                .split(",")
                .map(this._normalizeKey.bind(this))
                .filter(function (sKey, iIndex, aKeys) {
                    return sKey && aKeys.indexOf(sKey) === iIndex;
                });
            var oData = this._initialData("create");
            oData.requisitionKey = aRequisitionKeys[0] || this._normalizeKey(oArguments.RequisitionsKey);
            oData.requisitionKeys = aRequisitionKeys.length ? aRequisitionKeys : [oData.requisitionKey];
            oData.requisitionKeysCsv = oData.requisitionKeys.join(",");
            oData.requisitionCount = oData.requisitionKeys.length;
            this.getView().getModel("posting").setData(oData);
            this._syncPostingDateRules(true);
            this._showTwoPaneLayout();
            await this._loadRequisitions(oData.requisitionKeys);
            this.getView().getModel("posting").setProperty("/busy", false);
        },

        _onUpdateRouteMatched: async function (oEvent) {
            UnsavedChangesGuard.deactivate("posting-edit");
            var oArguments = oEvent.getParameter("arguments");
            var oData = this._initialData("update");
            oData.requisitionKey = this._normalizeKey(oArguments.RequisitionsKey);
            oData.postingKey = this._normalizeKey(oArguments.postingsKey);
            this.getView().getModel("posting").setData(oData);
            this._showTwoPaneLayout();

            try {
                var aRequisitionKeys = await this._loadPostingRequisitionKeys(
                    oData.postingKey,
                    oData.requisitionKey
                );
                oData.requisitionKeys = aRequisitionKeys;
                oData.requisitionKeysCsv = aRequisitionKeys.join(",");
                oData.requisitionCount = aRequisitionKeys.length;
                oData.requisitionKey = aRequisitionKeys[0] || oData.requisitionKey;
                this.getView().getModel("posting").setProperty("/requisitionKeys", oData.requisitionKeys);
                this.getView().getModel("posting").setProperty("/requisitionKeysCsv", oData.requisitionKeysCsv);
                this.getView().getModel("posting").setProperty("/requisitionCount", oData.requisitionCount);
                this.getView().getModel("posting").setProperty("/requisitionKey", oData.requisitionKey);

                // Load all linked Requisitions first, then let Posting-specific
                // values override common defaults.
                await Promise.all([
                    this._loadRequisitions(aRequisitionKeys),
                    this._loadPosting(oData.postingKey),
                    this._loadPostingBids(oData.postingKey)
                ]);
                this._syncPostingDateRules(false);
                this._storeOriginalPostingData();
            } finally {
                this.getView().getModel("posting").setProperty("/busy", false);
            }
        },

        _normalizeKey: function (sKey) {
            return decodeURIComponent(String(sKey || "")).replace(/^'+|'+$/g, "");
        },

        _showTwoPaneLayout: function () {
            FlexibleColumnLayoutState.showTwoColumns(this);
        },

        _updateFullScreenButton: function () {
            FlexibleColumnLayoutState.sync(this);
        },

        onToggleFullScreen: function () {
            FlexibleColumnLayoutState.toggleMidColumnFullScreen(this);
        },

        _storeOriginalPostingData: function () {
            var oData = this.getView().getModel("posting").getData();
            this._oOriginalPostingData = {
                postingStartDate: oData.postingStartDate,
                postingEndDate: oData.postingEndDate,
                postingDescription: oData.postingDescription,
                qualificationsSummary: oData.qualificationsSummary
            };
        },

        _restoreOriginalPostingData: function () {
            if (!this._oOriginalPostingData) {
                return;
            }
            var oModel = this.getView().getModel("posting");
            Object.keys(this._oOriginalPostingData).forEach(function (sProperty) {
                oModel.setProperty("/" + sProperty, this._oOriginalPostingData[sProperty]);
            }.bind(this));
            this._syncPostingDateRules(false);
        },

        onEdit: function () {
            var oModel = this.getView().getModel("posting");
            if (oModel.getProperty("/mode") !== "update" ||
                oModel.getProperty("/postingStatus") === "Cancelled") {
                return;
            }
            this._storeOriginalPostingData();
            oModel.setProperty("/isEditMode", true);
            UnsavedChangesGuard.activate("posting-edit", "Posting");
        },

        onCancelEdit: function () {
            var oModel = this.getView().getModel("posting");
            this._restoreOriginalPostingData();
            oModel.setProperty("/isEditMode", false);
            UnsavedChangesGuard.deactivate("posting-edit");
        },

        _requestObject: async function (sPath, mParameters) {
            var oBinding = this.getView().getModel().bindContext(sPath, null, mParameters || {});
            try {
                return await oBinding.requestObject();
            } finally {
                if (typeof oBinding.destroy === "function") {
                    oBinding.destroy();
                }
            }
        },

        _loadPostingRequisitionKeys: async function (sPostingKey, sFallbackRequisitionKey) {
            var oListBinding;
            try {
                oListBinding = this.getView().getModel().bindList(
                    "/PostingRequisitions",
                    null,
                    null,
                    [
                        new Filter("posting_ID", FilterOperator.EQ, sPostingKey),
                        new Filter("isDeleted", FilterOperator.EQ, false)
                    ],
                    { $select: "requisition_ID,isPrimary" }
                );
                var aContexts = await oListBinding.requestContexts(0, 5000);
                var aLinks = aContexts.map(function (oContext) { return oContext.getObject(); });
                aLinks.sort(function (left, right) {
                    return Number(Boolean(right.isPrimary)) - Number(Boolean(left.isPrimary));
                });
                var aKeys = aLinks.map(function (oLink) { return oLink.requisition_ID; }).filter(Boolean);
                if (aKeys.length === 0 && sFallbackRequisitionKey) {
                    aKeys.push(sFallbackRequisitionKey);
                }
                return aKeys;
            } finally {
                if (oListBinding && typeof oListBinding.destroy === "function") {
                    oListBinding.destroy();
                }
            }
        },

        _loadRequisitions: async function (aRequisitionKeys) {
            var oPostingModel = this.getView().getModel("posting");
            var aKeys = (Array.isArray(aRequisitionKeys) ? aRequisitionKeys : [aRequisitionKeys])
                .map(this._normalizeKey.bind(this))
                .filter(Boolean);
            try {
                var aRequisitions = await Promise.all(aKeys.map(function (sRequisitionKey) {
                    return this._requestObject("/Requisitions(" + sRequisitionKey + ")", {
                        $select: [
                            "ID",
                            "requisitionId",
                            "status",
                            "approvalStatus",
                            "hiringLeaderName",
                            "postingDescription",
                            "desiredQualifications",
                            "laborAgreementDept",
                            "classALicense",
                            "gasPoolDrugTest",
                            "promoDemoArea",
                            "bidCode",
                            "pointOfAssembly",
                            "overDriverVehicleRatio"
                        ].join(","),
                        $expand: [
                            "jobCode($select=code,description)",
                            "hiringLeader($select=employeeId,bidUnit_code;$expand=bidUnit($select=code,description))",
                            "primaryPosition($select=positionId,businessUnit;$expand=headquarter($select=code,description),location($select=code,description))"
                        ].join(",")
                    });
                }.bind(this)));

                if (aRequisitions.length === 0) {
                    return;
                }
                var oRequisition = aRequisitions[0];
                var oJobCode = oRequisition.jobCode || {};
                var oPosition = oRequisition.primaryPosition || {};
                var oHeadquarter = oPosition.headquarter || {};
                var oHiringLeader = oRequisition.hiringLeader || {};
                var oBidUnit = oHiringLeader.bidUnit || {};
                var sJobTitle = oJobCode.description || "";

                oPostingModel.setProperty("/requisitionId", oRequisition.requisitionId || "");
                oPostingModel.setProperty(
                    "/requisitionDisplay",
                    aRequisitions.map(function (oRow) {
                        return codeAndDescription(
                            oRow.requisitionId,
                            oRow.jobCode && oRow.jobCode.description || ""
                        );
                    }).join("; ")
                );
                oPostingModel.setProperty("/requisitionStatus", aRequisitions.every(function (oRow) {
                    return oRow.status === aRequisitions[0].status;
                }) ? oRequisition.status || "" : "Multiple");
                oPostingModel.setProperty("/approvalStatus", aRequisitions.every(function (oRow) {
                    return oRow.approvalStatus === aRequisitions[0].approvalStatus;
                }) ? oRequisition.approvalStatus || "" : "Multiple");
                oPostingModel.setProperty("/jobTitle", sJobTitle);
                oPostingModel.setProperty(
                    "/jobCodeDisplay",
                    codeAndDescription(oJobCode.code, oJobCode.description)
                );
                oPostingModel.setProperty("/headquarters", oHeadquarter.description || "");
                oPostingModel.setProperty(
                    "/headquartersDisplay",
                    codeAndDescription(oHeadquarter.code, oHeadquarter.description)
                );
                oPostingModel.setProperty(
                    "/location",
                    oPosition.location && oPosition.location.description || ""
                );
                oPostingModel.setProperty("/hiringLeader", oRequisition.hiringLeaderName || "");
                oPostingModel.setProperty(
                    "/bidUnitDisplay",
                    codeAndDescription(
                        oBidUnit.code || oHiringLeader.bidUnit_code || oPosition.businessUnit,
                        oBidUnit.description
                    )
                );
                var aBidCodes = Array.from(new Set(aRequisitions.map(function (oRow) {
                    return String(oRow.bidCode || "").trim();
                }).filter(Boolean)));
                oPostingModel.setProperty(
                    "/bidCode",
                    aBidCodes.length === 1 ? aBidCodes[0] : aBidCodes.join(", ")
                );
                oPostingModel.setProperty("/laborAgreementDept", oRequisition.laborAgreementDept || "");
                oPostingModel.setProperty("/classALicenseText", yesNo(oRequisition.classALicense));
                oPostingModel.setProperty("/overDriverVehicleRatio", oRequisition.overDriverVehicleRatio || "");
                oPostingModel.setProperty("/gasPoolDrugTestText", yesNo(oRequisition.gasPoolDrugTest));
                oPostingModel.setProperty("/promoDemoArea", oRequisition.promoDemoArea || "");
                oPostingModel.setProperty("/pointOfAssembly", oRequisition.pointOfAssembly || "");

                if (oPostingModel.getProperty("/mode") === "create") {
                    oPostingModel.setProperty("/postingId", "New Posting");
                    oPostingModel.setProperty("/postingDescription", oRequisition.postingDescription || "");
                    oPostingModel.setProperty("/qualificationsSummary", oRequisition.desiredQualifications || "");
                }
            } catch (oError) {
                MessageBox.error("Unable to load Requisition details: " + oError.message);
            }
        },

        _loadPosting: async function (sPostingKey) {
            var oPostingModel = this.getView().getModel("posting");
            try {
                var oPosting = await this._requestObject("/Postings(" + sPostingKey + ")", {
                    $select: "ID,postingId,status,beginDate,endDate,laborAgreementDept,postingDescription,qualificationsSummary",
                    $expand: "jobCode($select=code,description)"
                });

                oPostingModel.setProperty("/postingId", oPosting.postingId || "");
                oPostingModel.setProperty(
                    "/pageTitle",
                    "Posting Details" + (oPosting.postingId ? " - " + oPosting.postingId : "")
                );
                oPostingModel.setProperty("/postingStatus", oPosting.status || "");
                if (oPosting.jobCode) {
                    oPostingModel.setProperty(
                        "/jobCodeDisplay",
                        codeAndDescription(oPosting.jobCode.code, oPosting.jobCode.description)
                    );
                    oPostingModel.setProperty("/jobTitle", oPosting.jobCode.description || "");
                }
                if (oPosting.laborAgreementDept) {
                    oPostingModel.setProperty("/laborAgreementDept", oPosting.laborAgreementDept);
                }
                oPostingModel.setProperty(
                    "/modeLabel",
                    oPosting.status === "Cancelled" ? "Cancelled Posting" : "Existing Posting"
                );
                oPostingModel.setProperty("/postingStartDate", oPosting.beginDate || today());
                oPostingModel.setProperty("/postingEndDate", oPosting.endDate || addDays(today(), 7));
                oPostingModel.setProperty("/postingDescription", oPosting.postingDescription || "");
                oPostingModel.setProperty("/qualificationsSummary", oPosting.qualificationsSummary || "");
            } catch (oError) {
                MessageBox.error("Unable to load Posting details: " + oError.message);
            }
        },

        _loadPostingBids: async function (sPostingKey) {
            var oPostingModel = this.getView().getModel("posting");
            var oListBinding;
            oPostingModel.setProperty("/bidsBusy", true);
            try {
                oListBinding = this.getView().getModel().bindList(
                    "/BidSubmissions",
                    null,
                    null,
                    [
                        new Filter({
                            filters: [
                                new Filter("posting_ID", FilterOperator.EQ, sPostingKey),
                                new Filter("isDeleted", FilterOperator.EQ, false)
                            ],
                            and: true
                        })
                    ],
                    {
                        $select: [
                            "ID",
                            "bidEventId",
                            "bidPriority",
                            "bidSequence",
                            "disposition",
                            "submissionDateTime",
                            "tieBreakCode",
                            "lastActionDate"
                        ].join(","),
                        $expand: [
                            "posting($select=postingId)",
                            "employee($select=employeeId,legalFirstName,legalLastName,adjustedServiceDate;$expand=headquarter($select=code,description),currentJobCode($select=code,description))",
                            "position($select=positionTitle;$expand=jobCode($select=code,description))",
                            "lastAction($select=ID,ActionType,ActionDesc)",
                            "lastActionReason($select=ID,ActionRsn,ActionRsnDesc)"
                        ].join(",")
                    }
                );
                var aContexts = await oListBinding.requestContexts(0, 5000);
                var aBids = aContexts.map(function (oContext) {
                    var oBid = oContext.getObject();
                    var oEmployee = oBid.employee || {};
                    var oCurrentJob = oEmployee.currentJobCode || {};
                    var oPositionJob = oBid.position && oBid.position.jobCode || {};
                    var oHeadquarter = oEmployee.headquarter || {};
                    return {
                        ID: oBid.ID,
                        bidEventId: oBid.bidEventId || "",
                        bidSequence: oBid.bidSequence || "",
                        bidPriority: oBid.bidPriority || "",
                        submissionDateTime: oBid.submissionDateTime || "",
                        employeeId: oEmployee.employeeId || "",
                        bidderName: bidderName(oEmployee),
                        jobTitle: oCurrentJob.description || oPositionJob.description ||
                            oBid.position && oBid.position.positionTitle || "",
                        headquarters: oHeadquarter.code || "",
                        headquartersTitle: oHeadquarter.description || "",
                        postingId: oBid.posting && oBid.posting.postingId ||
                            oPostingModel.getProperty("/postingId") || "",
                        adjustedServiceDate: displayDate(oEmployee.adjustedServiceDate),
                        tieBreakCode: oBid.tieBreakCode || "",
                        disposition: oBid.disposition || "",
                        lastAction: oBid.lastAction &&
                            (oBid.lastAction.ActionDesc || oBid.lastAction.ActionType) || "",
                        actionReason: oBid.lastActionReason &&
                            (oBid.lastActionReason.ActionRsnDesc || oBid.lastActionReason.ActionRsn) || "",
                        actionDate: displayDate(oBid.lastActionDate)
                    };
                });
                var comparePriorityCodes = function (vLeft, vRight) {
                    var sLeft = String(vLeft || "").trim().toUpperCase();
                    var sRight = String(vRight || "").trim().toUpperCase();
                    var group = function (sCode) {
                        if (!sCode) { return 3; }
                        if (!/^[A-Z0-9]{1,3}$/.test(sCode)) { return 2; }
                        return /^[A-Z]/.test(sCode) ? 0 : 1;
                    };
                    var iGroupDifference = group(sLeft) - group(sRight);
                    return iGroupDifference || sLeft.localeCompare(sRight, undefined, { numeric: true, sensitivity: "base" });
                };
                var sequenceRank = function (vSequence) {
                    var iSequence = Number(vSequence || 0);
                    return iSequence > 0 ? iSequence : 1000000;
                };
                aBids.sort(function (oLeft, oRight) {
                    return sequenceRank(oLeft.bidSequence) - sequenceRank(oRight.bidSequence) ||
                        comparePriorityCodes(oLeft.bidPriority, oRight.bidPriority) ||
                        String(oLeft.tieBreakCode || "").localeCompare(String(oRight.tieBreakCode || ""), undefined, { numeric: true }) ||
                        String(oLeft.submissionDateTime || "").localeCompare(String(oRight.submissionDateTime || "")) ||
                        String(oLeft.bidEventId || "").localeCompare(String(oRight.bidEventId || ""), undefined, { numeric: true });
                });
                oPostingModel.setProperty("/associatedBids", aBids);
                oPostingModel.setProperty("/associatedBidCount", aBids.length);
            } catch (oError) {
                console.warn("[PostingMaintenance] Unable to load associated Bids:", oError);
                oPostingModel.setProperty("/associatedBids", []);
                oPostingModel.setProperty("/associatedBidCount", 0);
            } finally {
                if (oListBinding && typeof oListBinding.destroy === "function") {
                    oListBinding.destroy();
                }
                oPostingModel.setProperty("/bidsBusy", false);
            }
        },

        onRefreshAssociatedBids: async function () {
            var oPostingModel = this.getView().getModel("posting");
            var sPostingKey = oPostingModel.getProperty("/postingKey");
            if (!sPostingKey || oPostingModel.getProperty("/bidsBusy")) {
                return;
            }
            await this._loadPostingBids(sPostingKey);
        },

        _syncPostingDateRules: function (bAdjustEndDate) {
            var oPostingModel = this.getView().getModel("posting");
            var sStartDate = oPostingModel.getProperty("/postingStartDate");
            if (!sStartDate) {
                return;
            }

            var sMinimumEndDate = addDays(sStartDate, 7);
            var sCurrentEndDate = oPostingModel.getProperty("/postingEndDate");
            oPostingModel.setProperty("/minimumPostingEndDate", sMinimumEndDate);

            if (bAdjustEndDate && (!sCurrentEndDate || sCurrentEndDate < sMinimumEndDate)) {
                oPostingModel.setProperty("/postingEndDate", sMinimumEndDate);
            }

            var oEndDatePicker = this.byId("PostingEndDate");
            if (oEndDatePicker) {
                oEndDatePicker.setMinDate(parseDateOnly(sMinimumEndDate));
                oEndDatePicker.setValueState("None");
                oEndDatePicker.setValueStateText("");
            }
        },

        onPostingStartDateChange: function (oEvent) {
            var sStartDate = oEvent.getSource().getValue();
            this.getView().getModel("posting").setProperty("/postingStartDate", sStartDate);
            this._syncPostingDateRules(true);
        },

        onPostingEndDateChange: function (oEvent) {
            var oEndDatePicker = oEvent.getSource();
            var oPostingModel = this.getView().getModel("posting");
            var sEndDate = oEndDatePicker.getValue();
            var sMinimumEndDate = oPostingModel.getProperty("/minimumPostingEndDate") ||
                addDays(oPostingModel.getProperty("/postingStartDate"), 7);

            oPostingModel.setProperty("/postingEndDate", sEndDate);
            if (sEndDate && sEndDate < sMinimumEndDate) {
                oEndDatePicker.setValueState("Error");
                oEndDatePicker.setValueStateText(
                    "Posting End Date must be at least 7 calendar days after Posting Start Date."
                );
            } else {
                oEndDatePicker.setValueState("None");
                oEndDatePicker.setValueStateText("");
            }
        },

        _validate: function () {
            var oData = this.getView().getModel("posting").getData();
            if (oData.postingStatus === "Cancelled") {
                MessageBox.warning("A Cancelled Posting cannot be updated.");
                return false;
            }
            if (!oData.postingStartDate || !oData.postingEndDate ||
                !String(oData.postingDescription || "").trim() ||
                !String(oData.qualificationsSummary || "").trim()) {
                MessageBox.error("Please complete all mandatory Posting fields.");
                return false;
            }

            var sMinimumEndDate = addDays(oData.postingStartDate, 7);
            if (oData.postingEndDate < sMinimumEndDate) {
                MessageBox.error(
                    "Posting End Date must be at least 7 calendar days after Posting Start Date (" +
                    sMinimumEndDate + ")."
                );
                return false;
            }
            return true;
        },

        _executeAction: async function (sActionName, mParameters) {
            var oModel = this.getView().getModel();
            var oOperation = oModel.bindContext("/" + sActionName + "(...)", null, {
                $$updateGroupId: "PostingUpdateGroup"
            });

            Object.keys(mParameters).forEach(function (sName) {
                oOperation.setParameter(sName, mParameters[sName]);
            });

            var oExecution = oOperation.execute();
            await oModel.submitBatch("PostingUpdateGroup");
            await oExecution;
            return oOperation.getBoundContext().getObject();
        },

        _notifyRequisitionResultsChanged: function () {
            if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
            var oPostingState = this.getView().getModel("posting");
            window.dispatchEvent(new CustomEvent("bidconnect:requisition-data-changed", {
                detail: {
                    requisitionKey: oPostingState && oPostingState.getProperty("/requisitionKey") || "",
                    refreshResultList: true
                }
            }));
        },

        onSave: async function () {
            var oPostingState = this.getView().getModel("posting");
            if (oPostingState.getProperty("/mode") === "update" &&
                !oPostingState.getProperty("/isEditMode")) {
                return;
            }
            if (!this._validate()) {
                return;
            }

            var oPostingModel = this.getView().getModel("posting");
            var oData = oPostingModel.getData();
            oPostingModel.setProperty("/busy", true);

            try {
                var sActionName = oData.mode === "create" ? "createPosting" : "updatePosting";
                var mParameters = {
                    postingStartDate: oData.postingStartDate,
                    postingEndDate: oData.postingEndDate,
                    postingDescription: String(oData.postingDescription).trim(),
                    qualificationsSummary: String(oData.qualificationsSummary).trim()
                };

                if (oData.mode === "create") {
                    mParameters.requisitionId = oData.requisitionKey;
                    mParameters.requisitionIdsCsv = oData.requisitionKeysCsv || oData.requisitionKey;
                } else {
                    mParameters.postingID = oData.postingKey;
                }

                var oResult = await this._executeAction(sActionName, mParameters);
                if (!oResult || !oResult.success) {
                    throw new Error(oResult && oResult.message || "Posting operation failed.");
                }

                this._notifyRequisitionResultsChanged();
                UnsavedChangesGuard.deactivate(
                    oData.mode === "create" ? "posting-create" : "posting-edit"
                );

                var sDefaultMessage = oData.mode === "create"
                    ? "Posting has been created successfully."
                    : "Posting has been updated successfully.";

                MessageBox.success(oResult.message || sDefaultMessage, {
                    title: oData.mode === "create" ? "Posting Created" : "Posting Updated",
                    onClose: function () {
                        this.getView().getModel().refresh();
                        this._navigateBackToRequisition();
                    }.bind(this)
                });
            } catch (oError) {
                MessageBox.error((oData.mode === "create" ? "Create Posting failed: " : "Update Posting failed: ") + oError.message);
            } finally {
                oPostingModel.setProperty("/busy", false);
            }
        },

        onCancelPosting: function () {
            var oPostingModel = this.getView().getModel("posting");
            var oData = oPostingModel.getData();
            if (oData.mode !== "update" || !oData.isEditMode || !oData.postingKey || oData.postingStatus === "Cancelled") {
                return;
            }

            MessageBox.confirm(
                "Cancel " + (oData.postingId || "this Posting") + "? The Posting will remain available for audit but will no longer accept Bids.",
                {
                    title: "Cancel Posting",
                    emphasizedAction: MessageBox.Action.OK,
                    onClose: async function (sAction) {
                        if (sAction !== MessageBox.Action.OK) {
                            return;
                        }

                        oPostingModel.setProperty("/busy", true);
                        try {
                            var oResult = await this._executeAction("cancelPosting", {
                                postingID: oData.postingKey
                            });
                            if (!oResult || !oResult.success) {
                                throw new Error(oResult && oResult.message || "Posting cancellation failed.");
                            }

                            this._notifyRequisitionResultsChanged();
                            UnsavedChangesGuard.deactivate("posting-edit");

                            MessageBox.success(oResult.message || "Posting has been cancelled successfully.", {
                                title: "Posting Cancelled",
                                onClose: function () {
                                    this.getView().getModel().refresh();
                                    this._navigateBackToRequisition();
                                }.bind(this)
                            });
                        } catch (oError) {
                            MessageBox.error("Cancel Posting failed: " + oError.message);
                        } finally {
                            oPostingModel.setProperty("/busy", false);
                        }
                    }.bind(this)
                }
            );
        },

        onOpenBidsFocus: function () {
            if (this.getView().getModel("posting").getProperty("/isEditMode")) {
                return;
            }
            this.byId("AssociatedBidsFocusDialog").open();
        },

        onCloseBidsFocus: function () {
            this.byId("AssociatedBidsFocusDialog").close();
        },

        onBidsFocusClosed: function () {
            var oTable = this.byId("PostingAssociatedBidsFocusTable");
            if (oTable) {
                oTable.removeSelections(true);
            }
        },

        onAssociatedBidPress: function (oEvent) {
            var oContext = oEvent.getParameter("listItem").getBindingContext("posting");
            var sBidId = oContext && oContext.getProperty("ID");
            var sRequisitionKey = this.getView().getModel("posting").getProperty("/requisitionKey");
            if (!sBidId || !sRequisitionKey) {
                return;
            }

            var sPostingKey = this.getView().getModel("posting").getProperty("/postingKey");
            var oQuery = { BidID: sBidId };
            if (sPostingKey) {
                oQuery.PostingID = sPostingKey;
            }
            var oDialog = this.byId("AssociatedBidsFocusDialog");
            if (oDialog && oDialog.isOpen()) {
                oDialog.close();
            }
            this.getAppComponent().getRouter().navTo("BidDetailCustomPage", {
                RequisitionsKey: sRequisitionKey,
                query: oQuery
            });
        },

        onClose: function () {
            UnsavedChangesGuard.confirmLeave(function () {
                this._navigateBackToRequisition();
            }.bind(this));
        },

        _navigateBackToRequisition: function () {
            var sRequisitionKey = this.getView().getModel("posting").getProperty("/requisitionKey");
            this._showTwoPaneLayout();
            this.getAppComponent().getRouter().navTo("RequisitionsObjectPage", {
                RequisitionsKey: sRequisitionKey
            }, true);
        }
    });
});
