sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/FlexibleColumnLayoutState",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/UnsavedChangesGuard",
  
    "sap/m/Dialog",
    "sap/m/Button",
    "sap/m/Label",
    "sap/m/Input",           
    "sap/m/TextArea",     
    "sap/m/VBox"  , 
    "sap/ui/core/HTML", "sap/ui/richtexteditor/RichTextEditor"
], function (Controller, JSONModel, MessageToast, MessageBox, FlexibleColumnLayoutState, UnsavedChangesGuard, Dialog,
     Button, Label, Input, TextArea,VBox, HTML,RichTextEditor) {
    "use strict";

    return Controller.extend("htr.e0006.bidconnect.requisitionsearch.ext.controller.BidDetail", {

        onInit: function () {
            this.getView().setModel(new JSONModel(this._emptyExtraData()), "bidExtra");
            this.getView().setModel(new JSONModel(this._emptyActionData()), "bidAction");
            this.getView().setModel(new JSONModel(this._emptyAwardData()), "awardEdit");
            this.getView().setModel(new JSONModel(this._emptyAwardAllocationData()), "awardAllocation");
            this.getView().setModel(new JSONModel({
                howFilled: [], filteredHowFilled: [], contractSections: [], filteredContractSections: [],
                awardDispositions: [], nextAwardDispositions: [], availableAwardDispositions: [],
                events: [], eventReasons: [], filteredEventReasons: [], headquarters: [],
                employeeSubArea: "", maxReportDate: this._awardReportDateLimit()
            }), "awardLookup");
            this.getView().setModel(new JSONModel({ editMode: false }), "bidUi");
            FlexibleColumnLayoutState.initialize(this);

            var oRouter = this.getOwnerComponent().getAppComponent().getRouter();
            oRouter.getRoute("BidDetailCustomPage").attachPatternMatched(this._onRouteMatched, this);
        },

        formatDateTimeWithTimezone: function (sValue) {
            if (!sValue) return "";
            var oDate = new Date(sValue);
            if (Number.isNaN(oDate.getTime())) return String(sValue);
            return new Intl.DateTimeFormat(undefined, {
                year: "numeric", month: "short", day: "2-digit",
                hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short"
            }).format(oDate);
        },

        formatDate: function (sValue) {
            if (!sValue) return "";
            // Handle both ISO date strings (yyyy-MM-dd) and timestamps
            var oDate = new Date(sValue.length === 10 ? sValue + "T00:00:00" : sValue);
            if (Number.isNaN(oDate.getTime())) return String(sValue);
            var mm = String(oDate.getMonth() + 1).padStart(2, "0");
            var dd = String(oDate.getDate()).padStart(2, "0");
            return mm + "/" + dd + "/" + oDate.getFullYear();
        },

        _emptyExtraData: function () {
            return {
                bidder: {
                    bidEventId: "",
                    legalLastName: "",
                    legalFirstName: "",
                    employeeId: "",
                    lanId: "",
                    workEmail: "",
                    personalEmail: "",
                    employmentType: "",
                    headquarterDescription: "",
                    locationDescription: "",
                    unionDescription: "",
                    department: "",
                    division: "",
                    costCenter: "",
                    currentPositionTitle: "",
                    currentPositionId: "",
                    currentJobDescription: "",
                    currentWorkSchedule: "",
                    managerName: "",
                    payScaleGroup: "",
                    payScaleLevel: "",
                    careerStage: "",
                    tieBreakCode: "",
                    hireDate: "",
                    adjustedServiceDate: "",
                    bidARights: false,
                    topOfRateIndicator: false,
                    probationStatus: false,
                    currentActionDescription: "No action recorded",
                    currentReasonDescription: "No reason recorded",
                    currentNotes: "",
                    currentBidDisposition: "",
                    personnelArea: "",
                    personnelSubArea: ""
                },
                assessments: [],
                eligibility: {
                    disciplinaryRestriction: "",
                    restrictionDate: "",
                    recallLayoffStatus: "",
                    rehireEligibility: "",
                    requiredCertifications: "",
                    licenseExpiration: "",
                    medicalFitnessClearance: "",
                    priorityRanking: "",
                    priorityScenario: "",
                    priorityStatus: "",
                    priorityAssignedAt: "",
                    priorityRuleDescription: ""
                },
                activePD: [],
                actionHistory: [],
                awardOffer: {
                    exists: false,
                    awardId: "",
                    status: "",
                    awardDispositionStatus: 0,
                    awardDispositionDescription: "",
                    bidStatus: "",
                    employeeId: "",
                    positionId: "",
                    positionTitle: "",
                    positionStatus: "",
                    requisitionKey: "",
                    requisitionId: "",
                    requisitionDisplay: "",
                    allocationStatus: "",
                    allocatedAt: "",
                    allocatedBy: "",
                    bidAction: "",
                    bidReason: "",
                    reportDate: "",
                    notes: "",
                    contractSection: "",
                    contractSectionDescription: "",
                    otherAgreement: "",
                    howFilled: "",
                    howFilledDescription: "",
                    event: "",
                    eventReason: "",
                    payScaleLevel: "",
                    payRate: null,
                    headquarterCode: "",
                    headquarterDescription: "",
                    offerEmailType: "WORK",
                    offerEmailTo: "",
                    changedAt: "",
                    changedBy: ""
                }
            };
        },

        _emptyActionData: function () {
            return {
                actionId: "",
                reasonId: "",
                selectedActionType: null,
                selectedReasonCode: "",
                awardDispositionStatus: 0,
                reasonRequired: true,
                notesRequired: false,
                notes: "",
                currentPriority: "",
                overridePriority: "",
                optionsLoaded: false,
                availablePairs: [],
                availableActions: [],
                availableReasons: []
            };
        },

        _emptyAwardData: function () {
            return {
                exists: false,
                awardId: "",
                status: "Pending",
                awardDispositionStatus: 0,
                baseAwardDispositionStatus: 0,
                awardDispositionDescription: "",
                bidStatus: "InProcess",
                employeeId: "",
                positionId: "",
                positionTitle: "",
                positionStatus: "",
                requisitionKey: "",
                requisitionId: "",
                requisitionDisplay: "",
                allocationStatus: "",
                allocatedAt: "",
                allocatedBy: "",
                bidAction: "",
                bidReason: "",
                reportDate: "",
                notes: "",
                contractSection: "",
                contractSectionDescription: "",
                otherAgreement: "",
                howFilled: "",
                howFilledDescription: "",
                event: "",
                eventReason: "",
                payScaleLevel: "",
                payRate: null,
                headquarterCode: "",
                offerEmailType: "WORK",
                offerEmailTo: "",
                changedAt: "",
                changedBy: ""
            };
        },

        _emptyAwardAllocationData: function () {
            return {
                options: [],
                selectedRequisitionKey: "",
                currentAllocation: false,
                selectionRequired: false,
                autoSelected: false,
                editable: false,
                loading: false,
                message: ""
            };
        },

        _normalizeKey: function (sKey) {
            return decodeURIComponent(String(sKey || "")).replace(/^'+|'+$/g, "");
        },

        _setTwoColumnLayout: function () {
            FlexibleColumnLayoutState.showTwoColumns(this);
        },

        _updateFullScreenButton: function () {
            FlexibleColumnLayoutState.sync(this);
        },

        _onRouteMatched: async function (oEvent) {
            this._setTwoColumnLayout();

            var oArgs = oEvent.getParameter("arguments");
            var oQuery = oArgs["?query"] || {};
            this._sRequisitionKey = this._normalizeKey(oArgs.RequisitionsKey);
            this._sPostingKey = this._normalizeKey(oQuery.PostingID);
            this._sBidKey = this._normalizeKey(oQuery.BidID);

            if (!this._sBidKey) {
                return;
            }  
           // UnsavedChangesGuard.deactivate("bid-action");
           /// this.getView().getModel("bidUi").setProperty("/editMode", false);
            this.getView().getModel("bidExtra").setData(this._emptyExtraData());
            this.getView().getModel("bidAction").setData(this._emptyActionData());
            this.getView().getModel("awardEdit").setData(this._emptyAwardData());
            this.getView().getModel("awardAllocation").setData(this._emptyAwardAllocationData());
            this._scrollToFirstSection();

            // Keep the Object binding deliberately small. The detailed employee,
            // assessment, PD and action-history data is loaded through
            // getBidExtraInfo so one optional navigation cannot invalidate the
            // complete Bidder Details page.
            var that = this;
            that.getView().getModel("bidUi").setProperty("/editMode", true);
            await this.getView().bindElement({
                path: "/BidSubmissions(" + this._sBidKey + ")",
                events: {
                    dataRequested: function () {
                        that.getView().setBusy(true);
                    },
                    dataReceived: function () {
                        that.getView().setBusy(false);
                        // that._initializeActionForm();
                        // that._loadAvailableActionOptions();
                        //  var oUiModel = oView.getModel("bidUi");
           

                
                        
                          //  that._autoEnterEditMode();
                    
                    }
                }
            });

           await  this._loadBidExtraData(this._sBidKey).then(function () {
                return Promise.all([that._loadAwardLookups(), that._loadAwardRequisitionOptions()]);
            });
            await this.onEdit();
        },

        _scrollToFirstSection: function () {
            var oObjectPage = this.getView().byId("idBidderObjectPage");
            var oFirstSection = this.getView().byId("idTakeActionSection");
            if (oObjectPage && oFirstSection && typeof oObjectPage.setSelectedSection === "function") {
                oObjectPage.setSelectedSection(oFirstSection);
            }
        },

        _initializeActionForm: function () {
            var oActionModel = this.getView().getModel("bidAction");
            if (!oActionModel) {
                return;
            }
            var oCurrent = oActionModel.getData() || {};
            var sCurrentPriority = this.getView().getModel("bidExtra").getProperty("/eligibility/priorityRanking") ||
                (this.getView().getBindingContext() && this.getView().getBindingContext().getProperty("bidPriority")) || "";
            oActionModel.setData(Object.assign(this._emptyActionData(), {
                currentPriority: sCurrentPriority,
                optionsLoaded: Boolean(oCurrent.optionsLoaded),
                availablePairs: oCurrent.availablePairs || [],
                availableActions: oCurrent.availableActions || [],
                availableReasons: []
            }));
        },

        _loadAvailableActionOptions: async function () {
            if (!this._sBidKey) {
                return [];
            }
            var oView = this.getView();
            var oActionModel = oView.getModel("bidAction");
            var oOperation = oView.getModel().bindContext("/getAvailableBidActionOptions(...)");
            oOperation.setParameter("bidId", this._sBidKey);
            try {
                await oOperation.execute();
                var oResult = oOperation.getBoundContext().getObject();
                var aPairs = Array.isArray(oResult) ? oResult :
                    (oResult && Array.isArray(oResult.value) ? oResult.value : []);
                var mActions = {};
                aPairs.forEach(function (oPair) {
                    var sActionId = String(oPair.actionId);
                    if (!mActions[sActionId] || Number(oPair.displayOrder) < Number(mActions[sActionId].displayOrder)) {
                        mActions[sActionId] = {
                            actionId: sActionId,
                            actionType: oPair.actionType,
                            description: oPair.actionDescription,
                            displayText: oPair.actionType + " - " + oPair.actionDescription,
                            displayOrder: Number(oPair.actionDisplayOrder != null ? oPair.actionDisplayOrder : (oPair.displayOrder || 0))
                        };
                    }
                });
                var aActions = Object.keys(mActions).map(function (sKey) { return mActions[sKey]; })
                    .sort(function (a, b) {
                        return Number(a.actionType) - Number(b.actionType) ||
                            String(a.displayText || "").localeCompare(String(b.displayText || ""));
                    });
                // Add placeholder so Select doesn't auto-pick first real item
                aActions.unshift({ actionId: "", actionType: null, description: "", displayText: "-- Select Action --", displayOrder: -1 });
                oActionModel.setProperty("/availablePairs", aPairs);
                oActionModel.setProperty("/availableActions", aActions);
                oActionModel.setProperty("/availableReasons", []);
                oActionModel.setProperty("/optionsLoaded", true);
                return aActions;
            } catch (oError) {
                console.error("[BidDetail] Failed to load next Bid Actions:", oError);
                oActionModel.setProperty("/availablePairs", []);
                oActionModel.setProperty("/availableActions", []);
                oActionModel.setProperty("/availableReasons", []);
                oActionModel.setProperty("/optionsLoaded", true);
                MessageBox.warning("The next available Bid Actions could not be loaded.");
                return [];
            }
        },

        _autoEnterEditMode: function () {
            var oView = this.getView();
            var oUiModel = oView.getModel("bidUi");
            if (oUiModel.getProperty("/editMode")) {
                return;
            }
            // Always default to edit mode so the user can immediately add actions
            // without clicking the Edit button.
            this._initializeActionForm();
            this._initializeAwardForm();
            oUiModel.setProperty("/editMode", true);
            this._loadAwardRequisitionOptions();
            UnsavedChangesGuard.activate("bid-action", "Bid Action");
        },

        _loadBidExtraData: async function (sBidId) {
            var oView = this.getView();
            var oModel = oView.getModel();
            var oBidExtraModel = oView.getModel("bidExtra");
            var oFunctionContext = oModel.bindContext("/getBidExtraInfo(...)");
            oFunctionContext.setParameter("bidId", sBidId);

            try {
                await oFunctionContext.execute();
                var oResult = oFunctionContext.getBoundContext().getObject();
                var oEmpty = this._emptyExtraData();
                oBidExtraModel.setData({
                    bidder: oResult && oResult.bidder ? oResult.bidder : oEmpty.bidder,
                    assessments: oResult && Array.isArray(oResult.assessments) ? oResult.assessments : [],
                    eligibility: oResult && oResult.eligibility ? oResult.eligibility : oEmpty.eligibility,
                    activePD: oResult && Array.isArray(oResult.activePD) ? oResult.activePD : [],
                    actionHistory: oResult && Array.isArray(oResult.actionHistory) ? oResult.actionHistory : [],
                    awardOffer: oResult && oResult.awardOffer ? oResult.awardOffer : oEmpty.awardOffer
                });
                this._initializeAwardForm();
            } catch (oError) {
                // Bidder Information is the primary purpose of this page. Keep
                // the page usable even when an optional detail source is
                // temporarily unavailable; log the technical error without a
                // blocking dialog.
                console.error("[BidDetail] Failed to load Bidder detail data:", oError);
                oBidExtraModel.setData(this._emptyExtraData());
            }
        },

        _loadAwardRequisitionOptions: async function () {
            if (!this._sBidKey) {
                return [];
            }
            var oView = this.getView();
            var oAllocationModel = oView.getModel("awardAllocation");
            var oAwardModel = oView.getModel("awardEdit");
            oAllocationModel.setProperty("/loading", true);
            try {
                var oOperation = oView.getModel().bindContext("/getAvailableAwardRequisitions(...)");
                oOperation.setParameter("bidId", this._sBidKey);
                await oOperation.execute();
                var oResult = oOperation.getBoundContext().getObject();
                var aOptions = Array.isArray(oResult) ? oResult :
                    (oResult && Array.isArray(oResult.value) ? oResult.value : []);
                var oCurrent = aOptions.find(function (oItem) { return Boolean(oItem.isCurrentAllocation); });
                var sPersisted = String(oAwardModel.getProperty("/requisitionKey") || "");
                var oSelected = oCurrent || aOptions.find(function (oItem) {
                    return String(oItem.requisitionKey) === sPersisted;
                }) || aOptions.find(function (oItem) { return Boolean(oItem.isAutoSelected); }) || null;
                var bCurrent = Boolean(oCurrent);
                var bAwardAction = Number(oView.getModel("bidAction").getProperty("/selectedActionType")) === 40;
                var bAwardRelevant = Boolean(oAwardModel.getProperty("/exists")) || bAwardAction;
                var bEditable = Boolean(oView.getModel("bidUi").getProperty("/editMode")) && bAwardAction && !bCurrent;
                var sMessage = "";
                if (!bCurrent && aOptions.length > 1) {
                    sMessage = "Select the linked Requisition that this Award will consume.";
                } else if (!bCurrent && aOptions.length === 1) {
                    sMessage = "The only available linked Requisition has been selected automatically.";
                } else if (!bCurrent && aOptions.length === 0 && bAwardRelevant) {
                    sMessage = "No unallocated Requisitions remain for this Posting.";
                }
                oAllocationModel.setData({
                    options: aOptions,
                    selectedRequisitionKey: oSelected ? oSelected.requisitionKey : "",
                    currentAllocation: bCurrent,
                    selectionRequired: !bCurrent && aOptions.length > 1,
                    autoSelected: !bCurrent && aOptions.length === 1,
                    editable: bEditable,
                    loading: false,
                    message: sMessage
                });
                if (oSelected) {
                    this._applyAwardRequisitionSelection(oSelected, bCurrent);
                    await this._loadAwardHeadquarters(oSelected.requisitionKey);
                } else {
                    this._applyAwardRequisitionSelection(null, false);
                    oView.getModel("awardLookup").setProperty("/headquarters", [{ code: "", displayText: "-- Select Headquarters --" }]);
                }
                return aOptions;
            } catch (oError) {
                console.error("[BidDetail] Failed to load available Award Requisitions:", oError);
                oAllocationModel.setData(Object.assign(this._emptyAwardAllocationData(), {
                    message: "Available Requisitions could not be loaded."
                }));
                return [];
            }
        },

        _applyAwardRequisitionSelection: function (oSelected, bCurrent) {
            var oAwardModel = this.getView().getModel("awardEdit");
            oAwardModel.setProperty("/requisitionKey", oSelected ? (oSelected.requisitionKey || "") : "");
            oAwardModel.setProperty("/requisitionId", oSelected ? (oSelected.requisitionId || "") : "");
            oAwardModel.setProperty("/requisitionDisplay", oSelected ? (oSelected.displayText || "") : "");
            oAwardModel.setProperty("/positionId", oSelected ? (oSelected.positionId || "") : "");
            oAwardModel.setProperty("/positionTitle", oSelected ? (oSelected.positionTitle || "") : "");
            oAwardModel.setProperty("/positionStatus", oSelected ? (oSelected.positionStatus || "") : "");
            oAwardModel.setProperty("/payScaleLevel", oSelected ? (oSelected.payScaleLevel || "") : "");
            oAwardModel.setProperty("/payRate", oSelected && oSelected.payRate !== undefined ? oSelected.payRate : null);
            if (bCurrent) {
                oAwardModel.setProperty("/allocationStatus", "Active");
            }
        },

        _loadAwardHeadquarters: async function (sRequisitionKey) {
            var oLookupModel = this.getView().getModel("awardLookup");
            var oAwardModel = this.getView().getModel("awardEdit");
            if (!sRequisitionKey) {
                oLookupModel.setProperty("/headquarters", [{ code: "", displayText: "-- Select Headquarters --" }]);
                oAwardModel.setProperty("/headquarterCode", "");
                return [];
            }
            try {
                var oOperation = this.getView().getModel().bindContext("/getAvailableAwardHeadquarters(...)");
                oOperation.setParameter("bidId", this._sBidKey);
                oOperation.setParameter("requisitionId", sRequisitionKey);
                await oOperation.execute();
                var oResult = oOperation.getBoundContext().getObject();
                var aRows = Array.isArray(oResult) ? oResult : (oResult && Array.isArray(oResult.value) ? oResult.value : []);
                var aOptions = [{ code: "", displayText: "-- Select Headquarters --" }].concat(aRows.map(function (oRow) {
                    return Object.assign({}, oRow, { code: String(oRow.code || ""), displayText: oRow.displayText || oRow.code || "" });
                }));
                oLookupModel.setProperty("/headquarters", aOptions);
                var sCurrent = String(oAwardModel.getProperty("/headquarterCode") || "");
                if (sCurrent && !aRows.some(function (oRow) { return String(oRow.code || "") === sCurrent; })) {
                    oAwardModel.setProperty("/headquarterCode", "");
                }
                return aRows;
            } catch (oError) {
                console.error("[BidDetail] Failed to load Award Headquarters:", oError);
                oLookupModel.setProperty("/headquarters", [{ code: "", displayText: "-- Select Headquarters --" }]);
                return [];
            }
        },

        onAwardRequisitionChange: async function (oEvent) {
            var sKey = oEvent.getSource().getSelectedKey();
            var oAllocationModel = this.getView().getModel("awardAllocation");
            var aOptions = oAllocationModel.getProperty("/options") || [];
            var oSelected = aOptions.find(function (oItem) {
                return String(oItem.requisitionKey) === String(sKey);
            });
            oAllocationModel.setProperty("/selectedRequisitionKey", sKey || "");
            this._applyAwardRequisitionSelection(oSelected || null, false);
            var oAwardModel = this.getView().getModel("awardEdit");
            // Headquarters is a deliberate user choice. Changing Requisition clears
            // any prior value unless the same code is present in the new governed list.
            await this._loadAwardHeadquarters(sKey || "");
            this.onAwardFieldChanged();
        },

        _requestCollection: async function (sPath, iMax) {
            var oBinding = this.getView().getModel().bindList(sPath);
            var aContexts = await oBinding.requestContexts(0, iMax || 1000);
            return aContexts.map(function (oContext) { return oContext.getObject(); });
        },

        _loadAwardLookups: async function () {
            try {
                var aResults = await Promise.all([
                    this._requestCollection("/HowFilledOptions", 200),
                    this._requestCollection("/ContractSections", 1000),
                    this._requestCollection("/AwardDispositions", 200),
                    this._requestCollection("/NextAvailableAwardDispositions", 1000),
                    this._requestCollection("/AwardEvents", 200),
                    this._requestCollection("/AwardEventReasons", 500)
                ]);

                var oBidder = this.getView().getModel("bidExtra").getProperty("/bidder") || {};
                var sEmployeeSubArea = String(oBidder.personnelSubArea || "").trim();
                var bHasEmployeeSubArea = Boolean(sEmployeeSubArea);
                var matchesSubArea = function (vConfigured) {
                    var sConfigured = String(vConfigured == null ? "" : vConfigured).trim();
                    return bHasEmployeeSubArea && (sConfigured === "*" || sConfigured === sEmployeeSubArea);
                };
                var aSubAreaContractRows = aResults[1].filter(function (oRow) {
                    return String(oRow.ObsoleteCd || "").toUpperCase() !== "X" && matchesSubArea(oRow.PrsnlSubArea);
                }).sort(function (a, b) {
                    return Number(a.ID || 0) - Number(b.ID || 0) || String(a.ContractSectionCd || "").localeCompare(String(b.ContractSectionCd || ""), undefined, { numeric: true });
                });

                var mAllowedHowFilled = {};
                var bWildcardHowFilled = false;
                aSubAreaContractRows.forEach(function (oRow) {
                    if (oRow.HowFilledCd !== null && oRow.HowFilledCd !== undefined && String(oRow.HowFilledCd).trim()) {
                        mAllowedHowFilled[String(oRow.HowFilledCd)] = true;
                    } else {
                        bWildcardHowFilled = true;
                    }
                });
                var sCurrentHowFilled = String(this.getView().getModel("awardEdit").getProperty("/howFilled") || "");
                var aHowFilled = aResults[0].filter(function (oRow) {
                    var sCode = String(oRow.HowFilledCd);
                    return !bHasEmployeeSubArea || bWildcardHowFilled || Boolean(mAllowedHowFilled[sCode]) || sCode === sCurrentHowFilled;
                }).map(function (oRow) {
                    return Object.assign({}, oRow, {
                        key: String(oRow.HowFilledCd),
                        displayText: String(oRow.HowFilledCd) + " - " + (oRow.HowFilledDesc || "")
                    });
                }).sort(function (a, b) { return Number(a.HowFilledCd) - Number(b.HowFilledCd); });
                // Add placeholder
                aHowFilled.unshift({ key: "", HowFilledCd: "", HowFilledDesc: "", displayText: "-- Select How Filled --" });

                var mContractByCode = {};
                aSubAreaContractRows.forEach(function (oRow) {
                    var sCode = String(oRow.ContractSectionCd || "");
                    if (!sCode) return;
                    if (!mContractByCode[sCode]) {
                        mContractByCode[sCode] = {
                            key: sCode,
                            ContractSectionCd: sCode,
                            subAreas: [],
                            rawSubAreas: [],
                            howFilledCodes: []
                        };
                    }
                    var sSubArea = oRow.PrsnlSubArea !== null && oRow.PrsnlSubArea !== undefined ? String(oRow.PrsnlSubArea) : "";
                    if (sSubArea && mContractByCode[sCode].subAreas.indexOf(sSubArea) === -1) {
                        mContractByCode[sCode].subAreas.push(sSubArea);
                    }
                    if (mContractByCode[sCode].rawSubAreas.indexOf(sSubArea) === -1) {
                        mContractByCode[sCode].rawSubAreas.push(sSubArea);
                    }
                    var sConfiguredHowFilled = oRow.HowFilledCd === null || oRow.HowFilledCd === undefined ? "" : String(oRow.HowFilledCd);
                    if (mContractByCode[sCode].howFilledCodes.indexOf(sConfiguredHowFilled) === -1) {
                        mContractByCode[sCode].howFilledCodes.push(sConfiguredHowFilled);
                    }
                });
                var aContract = Object.keys(mContractByCode).map(function (sCode) {
                    var oGrouped = mContractByCode[sCode];
                    oGrouped.displayText = sCode + (oGrouped.subAreas.length ? " - Subarea " + oGrouped.subAreas.join(", ") : "");
                    return oGrouped;
                }).sort(function (a, b) {
                    return String(a.ContractSectionCd).localeCompare(String(b.ContractSectionCd), undefined, { numeric: true });
                });
                // Add placeholder
                aContract.unshift({ key: "", ContractSectionCd: "", subAreas: [], rawSubAreas: [], howFilledCodes: [], displayText: "-- Select Contract Section --" });

                var aAwardDispositions = aResults[2].map(function (oRow) {
                    return Object.assign({}, oRow, {
                        key: String(oRow.AwardDispStat),
                        displayText: String(oRow.AwardDispStat) + " - " + (oRow.AwardDispStatDesc || "")
                    });
                }).sort(function (a, b) { return Number(a.AwardDispStat) - Number(b.AwardDispStat); });
                var aNextAwardDispositions = aResults[3].map(function (oRow) {
                    return Object.assign({}, oRow, {
                        CurrentStatus: Number(oRow.CurrentStatus),
                        NextStatus: Number(oRow.NextStatus)
                    });
                });
                var aEvents = aResults[4].map(function (oRow) {
                    return { code: String(oRow.code || ""), description: oRow.description || "", displayText: String(oRow.code || "") + (oRow.description ? " - " + oRow.description : "") };
                }).sort(function (a, b) { return a.displayText.localeCompare(b.displayText); });
                aEvents.unshift({ code: "", description: "", displayText: "-- Select Event --" });
                var aEventReasons = aResults[5].map(function (oRow) {
                    return { code: String(oRow.code || ""), parentCode: String(oRow.parentCode || ""), description: oRow.description || "", displayText: String(oRow.code || "") + (oRow.description ? " - " + oRow.description : "") };
                }).sort(function (a, b) { return a.displayText.localeCompare(b.displayText); });

                var oLookupModel = this.getView().getModel("awardLookup");
                oLookupModel.setProperty("/howFilled", aHowFilled);
                oLookupModel.setProperty("/filteredHowFilled", aHowFilled);
                oLookupModel.setProperty("/contractSections", aContract);
                oLookupModel.setProperty("/employeeSubArea", sEmployeeSubArea);
                oLookupModel.setProperty("/awardDispositions", aAwardDispositions);
                oLookupModel.setProperty("/nextAwardDispositions", aNextAwardDispositions);
                oLookupModel.setProperty("/events", aEvents);
                oLookupModel.setProperty("/eventReasons", aEventReasons);
                oLookupModel.setProperty("/maxReportDate", this._awardReportDateLimit());

                // Contract Section and How Filled are deliberately not auto-filled.
                // The Award action requires an explicit user choice for each governed field.
                this._filterAwardContractSections();
                this._filterAwardEventReasons(false);
                this._refreshAwardDispositionOptions();
            } catch (oError) {
                console.warn("[BidDetail] Award Offer picklists could not be loaded", oError);
            }
        },

        _genericAwardStatusFromDisposition: function (iAwardDispositionStatus, sCurrentStatus) {
            var iStatus = Number(iAwardDispositionStatus || 0);
            if (iStatus === 1 || iStatus === 30) return "Accepted";
            if (iStatus === 2) return "AwardFilled";
            if (iStatus === 20 || iStatus === 35) return "Rescinded";
            if (iStatus >= 50 && iStatus <= 55) return "Cancelled";
            if (iStatus === 5 || iStatus === 15 || iStatus === 0 || (iStatus >= 70 && iStatus <= 79)) return "Pending";
            return sCurrentStatus || "Pending";
        },

        _refreshAwardDispositionOptions: function () {
            var oAwardModel = this.getView().getModel("awardEdit");
            var oLookupModel = this.getView().getModel("awardLookup");
            var oActionModel = this.getView().getModel("bidAction");
            var aMaster = oLookupModel.getProperty("/awardDispositions") || [];
            var aTransitions = oLookupModel.getProperty("/nextAwardDispositions") || [];
            if (!aMaster.length) return;

            var bExisting = Boolean(oAwardModel.getProperty("/exists"));
            var iActionDefault = Number(oActionModel.getProperty("/awardDispositionStatus") || 0);
            var iBase = Number(oAwardModel.getProperty("/baseAwardDispositionStatus") || 0);
            if (!bExisting && iActionDefault) iBase = iActionDefault;
            if (!iBase && Number(oAwardModel.getProperty("/awardDispositionStatus") || 0)) {
                iBase = Number(oAwardModel.getProperty("/awardDispositionStatus"));
            }
            oAwardModel.setProperty("/baseAwardDispositionStatus", iBase);

            var mMaster = {};
            aMaster.forEach(function (oRow) { mMaster[String(oRow.AwardDispStat)] = oRow; });
            var mAllowed = {};
            if (mMaster[String(iBase)] && String(mMaster[String(iBase)].Selectable || "").trim().toUpperCase() === "Y") mAllowed[String(iBase)] = mMaster[String(iBase)];
            aTransitions.filter(function (oRow) {
                return Number(oRow.CurrentStatus) === iBase && String(oRow.Selectable || "").toUpperCase() === "Y";
            }).forEach(function (oRow) {
                var oTarget = mMaster[String(Number(oRow.NextStatus))];
                // Direct Award Disposition maintenance must satisfy both selectable
                // controls: the transition row and the target Award Disposition.
                if (oTarget && String(oTarget.Selectable || "").trim().toUpperCase() === "Y") {
                    mAllowed[String(Number(oRow.NextStatus))] = oTarget;
                }
            });
            var aAvailable = Object.keys(mAllowed).map(function (sKey) { return mAllowed[sKey]; })
                .sort(function (a, b) { return Number(a.AwardDispStat) - Number(b.AwardDispStat); });
            oLookupModel.setProperty("/availableAwardDispositions", aAvailable);

            var iSelected = Number(oAwardModel.getProperty("/awardDispositionStatus") || 0);
            if (!mAllowed[String(iSelected)]) iSelected = iBase;
            var oSelected = mMaster[String(iSelected)] || {};
            oAwardModel.setProperty("/awardDispositionStatus", iSelected);
            oAwardModel.setProperty("/awardDispositionDescription", oSelected.AwardDispStatDesc || "");
            var sGeneric = this._genericAwardStatusFromDisposition(iSelected, oAwardModel.getProperty("/status"));
            oAwardModel.setProperty("/status", sGeneric);
            oAwardModel.setProperty("/bidStatus", this._awardStatusToBidStatus(sGeneric, iSelected));
        },

        onAwardDispositionChange: function (oEvent) {
            var iSelected = Number(oEvent.getSource().getSelectedKey() || 0);
            var oAwardModel = this.getView().getModel("awardEdit");
            var aRows = this.getView().getModel("awardLookup").getProperty("/availableAwardDispositions") || [];
            var oSelected = aRows.find(function (oRow) { return Number(oRow.AwardDispStat) === iSelected; }) || {};
            var sGeneric = this._genericAwardStatusFromDisposition(iSelected, oAwardModel.getProperty("/status"));
            oAwardModel.setProperty("/awardDispositionStatus", iSelected);
            oAwardModel.setProperty("/awardDispositionDescription", oSelected.AwardDispStatDesc || "");
            oAwardModel.setProperty("/status", sGeneric);
            oAwardModel.setProperty("/bidStatus", this._awardStatusToBidStatus(sGeneric, iSelected));
            this.onAwardFieldChanged();
        },

        _filterAwardContractSections: function () {
            var oAwardModel = this.getView().getModel("awardEdit");
            var oLookupModel = this.getView().getModel("awardLookup");
            var sHowFilled = String(oAwardModel.getProperty("/howFilled") || "").trim();
            var sContractSection = String(oAwardModel.getProperty("/contractSection") || "").trim();
            var aHowFilledRows = oLookupModel.getProperty("/howFilled") || [];
            var aContractRows = oLookupModel.getProperty("/contractSections") || [];

            // Mirror the CAP compatibility rule in the UI. Contract Section is first
            // constrained by Personnel Subarea when lookups are loaded; once either
            // Contract Section or How Filled is selected, the other dropdown exposes
            // only compatible values. A Contract Section row with blank HowFilledCd
            // remains a wildcard for any How Filled value, matching CAP validation.
            var aFilteredContracts = aContractRows.filter(function (oRow) {
                var sCode = String(oRow.ContractSectionCd || "").trim();
                if (!sCode || !sHowFilled) return true;
                var aCodes = Array.isArray(oRow.howFilledCodes) ? oRow.howFilledCodes.map(String) : [];
                return aCodes.indexOf("") >= 0 || aCodes.indexOf(sHowFilled) >= 0;
            });
            oLookupModel.setProperty("/filteredContractSections", aFilteredContracts);

            var oSelectedContract = aContractRows.find(function (oRow) {
                return String(oRow.ContractSectionCd || "").trim() === sContractSection;
            });
            var aContractHowFilled = oSelectedContract && Array.isArray(oSelectedContract.howFilledCodes)
                ? oSelectedContract.howFilledCodes.map(String) : [];
            var bAnyHowFilled = aContractHowFilled.indexOf("") >= 0;
            var aFilteredHowFilled = aHowFilledRows.filter(function (oRow) {
                var sCode = String(oRow.HowFilledCd == null ? "" : oRow.HowFilledCd).trim();
                if (!sCode || !sContractSection || bAnyHowFilled) return true;
                return aContractHowFilled.indexOf(sCode) >= 0;
            });
            oLookupModel.setProperty("/filteredHowFilled", aFilteredHowFilled);

            var oHowFilled = aHowFilledRows.find(function (oRow) {
                return String(oRow.HowFilledCd) === sHowFilled;
            });
            oAwardModel.setProperty("/howFilledDescription", oHowFilled ? (oHowFilled.displayText || "") : "");

            var oCurrent = aContractRows.find(function (oRow) {
                return String(oRow.ContractSectionCd) === sContractSection;
            });
            oAwardModel.setProperty("/contractSectionDescription", oCurrent ? (oCurrent.displayText || "") : "");
        },

        _isAwardContractHowFilledCompatible: function () {
            var oAwardModel = this.getView().getModel("awardEdit");
            var oLookupModel = this.getView().getModel("awardLookup");
            var sHowFilled = String(oAwardModel.getProperty("/howFilled") || "").trim();
            var sContractSection = String(oAwardModel.getProperty("/contractSection") || "").trim();
            if (!sHowFilled || !sContractSection) return false;
            var aContractRows = oLookupModel.getProperty("/contractSections") || [];
            var oContract = aContractRows.find(function (oRow) {
                return String(oRow.ContractSectionCd || "").trim() === sContractSection;
            });
            if (!oContract) return false;
            var aCodes = Array.isArray(oContract.howFilledCodes) ? oContract.howFilledCodes.map(String) : [];
            return aCodes.indexOf("") >= 0 || aCodes.indexOf(sHowFilled) >= 0;
        },

        onHowFilledChange: function (oEvent) {
            var sCode = oEvent.getSource().getSelectedKey();
            var oAwardModel = this.getView().getModel("awardEdit");
            var oLookupModel = this.getView().getModel("awardLookup");
            var aRows = oLookupModel.getProperty("/howFilled") || [];
            var oSelected = aRows.find(function (oRow) { return String(oRow.HowFilledCd) === String(sCode); });
            oAwardModel.setProperty("/howFilled", sCode || "");
            oAwardModel.setProperty("/howFilledDescription", oSelected ? oSelected.displayText : "");

            // Keep Contract Section and How Filled as explicit user choices.
            // Both lists are already constrained to the bidder Personnel Subarea;
            // do not silently clear one field when the other changes. The CAP
            // service remains the authoritative compatibility validator on save.
            this._filterAwardContractSections();
            this.onAwardFieldChanged();
        },

        onContractSectionChange: function (oEvent) {
            var sCode = oEvent.getSource().getSelectedKey();
            var oAwardModel = this.getView().getModel("awardEdit");
            var oLookupModel = this.getView().getModel("awardLookup");
            var aRows = oLookupModel.getProperty("/filteredContractSections") || [];
            var oSelected = aRows.find(function (oRow) { return String(oRow.ContractSectionCd) === String(sCode); });
            oAwardModel.setProperty("/contractSection", sCode || "");
            oAwardModel.setProperty("/contractSectionDescription", oSelected ? oSelected.displayText : "");

            // Do not blank How Filled when Contract Section changes. Recalculate
            // the dependent How Filled choices so only compatible values remain
            // selectable while preserving any explicit value already in the model.
            this._filterAwardContractSections();
            this.onAwardFieldChanged();
        },

        _initializeAwardForm: function () {
            var oExtraModel = this.getView().getModel("bidExtra");
            var oAwardModel = this.getView().getModel("awardEdit");
            var oAward = oExtraModel.getProperty("/awardOffer") || {};
            var oBidder = oExtraModel.getProperty("/bidder") || {};
            var iDisposition = Number(oAward.awardDispositionStatus || 0);
            oAwardModel.setData(Object.assign(this._emptyAwardData(), oAward, {
                exists: Boolean(oAward.exists),
                status: oAward.status || "Pending",
                awardDispositionStatus: iDisposition,
                baseAwardDispositionStatus: iDisposition,
                bidStatus: oAward.bidStatus || oBidder.currentBidDisposition || "InProcess",
                employeeId: oAward.employeeId || oBidder.employeeId || "",
                positionId: oAward.positionId || "",
                positionStatus: oAward.positionStatus || "",
                payScaleLevel: oAward.payScaleLevel || "",
                offerEmailType: "WORK",
                offerEmailTo: oBidder.workEmail || oAward.offerEmailTo || ""
            }));
            this._filterAwardContractSections();
            this._filterAwardEventReasons(false);
            this._refreshAwardDispositionOptions();
            var oAllocationModel = this.getView().getModel("awardAllocation");
            if (oAllocationModel && oAward.requisitionKey) {
                oAllocationModel.setProperty("/selectedRequisitionKey", oAward.requisitionKey);
                oAllocationModel.setProperty("/currentAllocation", oAward.allocationStatus === "Active");
            }
        },

        _awardStatusToBidStatus: function (sStatus, iAwardDispositionStatus) {
            var iSourceStatus = Number(iAwardDispositionStatus || 0);
            if (iSourceStatus >= 70 && iSourceStatus <= 77) {
                return "Hold";
            }
            switch (String(sStatus || "")) {
            case "Accepted":
            case "AwardFilled":
            case "Completed":
                return "Awarded";
            case "Declined":
                return "Declined";
            case "Rescinded":
            case "Cancelled":
                return "Bypassed";
            case "Offered":
            case "Pending":
            default:
                return "InProcess";
            }
        },

        _dateOnly: function (oDate) {
            var y = oDate.getFullYear();
            var m = String(oDate.getMonth() + 1).padStart(2, "0");
            var d = String(oDate.getDate()).padStart(2, "0");
            return y + "-" + m + "-" + d;
        },

        _awardReportDateLimit: function () {
            var oDate = new Date();
            oDate.setHours(12, 0, 0, 0);
            var iAdded = 0;
            while (iAdded < 11) {
                oDate.setDate(oDate.getDate() + 1);
                var iDay = oDate.getDay();
                if (iDay !== 0 && iDay !== 6) {
                    iAdded += 1;
                }
            }
            return oDate;
        },

        _filterAwardEventReasons: function (bClearInvalid) {
            var oLookupModel = this.getView().getModel("awardLookup");
            var oAwardModel = this.getView().getModel("awardEdit");
            var normalize = function (v) { return String(v == null ? "" : v).trim().toUpperCase(); };
            var sEvent = normalize(oAwardModel.getProperty("/event"));
            var aAll = (oLookupModel.getProperty("/eventReasons") || []).filter(function (oRow) {
                return Boolean(normalize(oRow.code));
            });
            var bAnyParentConfigured = aAll.some(function (oRow) { return Boolean(normalize(oRow.parentCode)); });
            var aCandidates = aAll.filter(function (oRow) {
                var sParent = normalize(oRow.parentCode);
                // Parent Code is optional for legacy/unscoped Event Reasons. If
                // parent relationships are maintained, only the selected Event's
                // reasons plus unscoped rows are offered.
                return !bAnyParentConfigured || !sParent || sParent === sEvent;
            });

            // The same reason code may exist more than once in legacy/configured
            // data (for example once unscoped and once under a specific Event).
            // Present each code once and prefer the exact Event-scoped row over an
            // unscoped duplicate. This mirrors CAP validation below.
            var mByCode = {};
            aCandidates.forEach(function (oRow) {
                var sCode = normalize(oRow.code);
                var sParent = normalize(oRow.parentCode);
                var iScore = sEvent && sParent === sEvent ? 2 : (!sParent ? 1 : 0);
                if (!mByCode[sCode] || iScore > mByCode[sCode].score) {
                    mByCode[sCode] = { row: oRow, score: iScore };
                }
            });
            var aConfigured = Object.keys(mByCode).map(function (sCode) { return mByCode[sCode].row; })
                .sort(function (a, b) { return String(a.displayText || a.code).localeCompare(String(b.displayText || b.code)); });
            var aFiltered = [{ code: "", parentCode: "", description: "", displayText: "-- Select Event Reason --" }].concat(aConfigured);
            oLookupModel.setProperty("/filteredEventReasons", aFiltered);
            if (bClearInvalid) {
                var sReason = normalize(oAwardModel.getProperty("/eventReason"));
                if (sReason && !aConfigured.some(function (oRow) { return normalize(oRow.code) === sReason; })) {
                    oAwardModel.setProperty("/eventReason", "");
                }
            }
        },

        onAwardEventChange: function (oEvent) {
            this.getView().getModel("awardEdit").setProperty("/event", oEvent.getSource().getSelectedKey() || "");
            this._filterAwardEventReasons(true);
            this.onAwardFieldChanged();
        },

        onAwardEventReasonChange: function (oEvent) {
            this.getView().getModel("awardEdit").setProperty("/eventReason", oEvent.getSource().getSelectedKey() || "");
            this.onAwardFieldChanged();
        },

        _validateAwardOfferForSubmit: function () {
            var oAward = this.getView().getModel("awardEdit").getData() || {};
            var aRequired = [
                ["reportDate", "Report Date"],
                ["contractSection", "Contract Section"],
                ["otherAgreement", "Other Agreement"],
                ["howFilled", "How Filled"],
                ["event", "Event"],
                ["eventReason", "Event Reason"],
                ["headquarterCode", "Headquarters"]
            ];
            var aMissing = aRequired.filter(function (aField) {
                return !String(oAward[aField[0]] == null ? "" : oAward[aField[0]]).trim();
            }).map(function (aField) { return aField[1]; });
            if (aMissing.length) {
                MessageBox.error("Complete all required Award Offer fields before submitting: " + aMissing.join(", ") + ".");
                return false;
            }
            if (!String(oAward.payScaleLevel || "").trim() || oAward.payRate === null || oAward.payRate === undefined || oAward.payRate === "") {
                MessageBox.error("Pay Scale Level and Pay Rate could not be derived from the EC-sourced Position. Correct the Position compensation data before submitting the Award.");
                return false;
            }
            if (!this._isAwardContractHowFilledCompatible()) {
                var sSubArea = String(this.getView().getModel("awardLookup").getProperty("/employeeSubArea") || "").trim();
                MessageBox.error(
                    "Select a Contract Section and How Filled combination configured for bidder Personnel Subarea " +
                    (sSubArea || "the current bidder") + "."
                );
                return false;
            }
            var oSelectedDate = new Date(String(oAward.reportDate) + "T12:00:00");
            var oToday = new Date();
            oToday.setHours(0, 0, 0, 0);
            var oMax = this._awardReportDateLimit();
            oMax.setHours(23, 59, 59, 999);
            if (Number.isNaN(oSelectedDate.getTime()) || oSelectedDate < oToday || oSelectedDate > oMax) {
                MessageBox.error("Report Date must be today or earlier than/equal to the 11-business-day maximum (" + this._dateOnly(this._awardReportDateLimit()) + ").");
                return false;
            }
            return true;
        },

        _applyAwardActionDefaults: function () {
            var oActionModel = this.getView().getModel("bidAction");
            var oAwardModel = this.getView().getModel("awardEdit");
            var iActionType = Number(oActionModel.getProperty("/selectedActionType"));
            var iActionDisposition = Number(oActionModel.getProperty("/awardDispositionStatus") || 0);
            var bExisting = Boolean(oAwardModel.getProperty("/exists"));

            if (!bExisting && iActionType === 40) {
                oAwardModel.setProperty("/baseAwardDispositionStatus", iActionDisposition);
                oAwardModel.setProperty("/awardDispositionStatus", iActionDisposition);
                if (!String(oAwardModel.getProperty("/reportDate") || "").trim()) {
                    oAwardModel.setProperty("/reportDate", this._dateOnly(this._awardReportDateLimit()));
                }
            }
            this._refreshAwardDispositionOptions();

            if (iActionType === 40 || bExisting) {
                this._loadAwardRequisitionOptions();
            }

            if (bExisting && iActionDisposition) {
                var aAvailable = this.getView().getModel("awardLookup").getProperty("/availableAwardDispositions") || [];
                var bAllowed = aAvailable.some(function (oRow) {
                    return Number(oRow.AwardDispStat) === iActionDisposition;
                });
                if (bAllowed) {
                    oAwardModel.setProperty("/awardDispositionStatus", iActionDisposition);
                    this._refreshAwardDispositionOptions();
                }
            }
        },

        _setAwardParameters: function (oOperation) {
            var oAwardModel = this.getView().getModel("awardEdit");
            var oActionModel = this.getView().getModel("bidAction");
            var bRelevant = Boolean(oAwardModel.getProperty("/exists")) ||
                Number(oActionModel.getProperty("/selectedActionType")) === 40;
            if (!bRelevant) {
                return;
            }
            oOperation.setParameter("awardStatus", oAwardModel.getProperty("/status") || "Pending");
            oOperation.setParameter("awardDispositionStatus", Number(oAwardModel.getProperty("/awardDispositionStatus") || 0));
            oOperation.setParameter("awardReportDate", oAwardModel.getProperty("/reportDate") || null);
            oOperation.setParameter("awardNotes", oAwardModel.getProperty("/notes") || "");
            oOperation.setParameter("contractSection", oAwardModel.getProperty("/contractSection") || "");
            oOperation.setParameter("otherAgreement", oAwardModel.getProperty("/otherAgreement") || "");
            oOperation.setParameter("howFilled", oAwardModel.getProperty("/howFilled") || "");
            oOperation.setParameter("event", oAwardModel.getProperty("/event") || "");
            oOperation.setParameter("eventReason", oAwardModel.getProperty("/eventReason") || "");
            oOperation.setParameter("payScaleLevel", null);
            oOperation.setParameter("payRate", null);
            oOperation.setParameter("headquarterCode", oAwardModel.getProperty("/headquarterCode") || "");
            oOperation.setParameter("offerEmailType", "WORK");
            oOperation.setParameter("offerEmailTo", (this.getView().getModel("bidExtra").getProperty("/bidder/workEmail") || ""));
            oOperation.setParameter("awardRequisitionId", this.getView().getModel("awardAllocation").getProperty("/selectedRequisitionKey") || null);
        },

        onAwardStatusChange: function () {
            var oAwardModel = this.getView().getModel("awardEdit");
            oAwardModel.setProperty("/bidStatus", this._awardStatusToBidStatus(oAwardModel.getProperty("/status"), oAwardModel.getProperty("/awardDispositionStatus")));
            this.onAwardFieldChanged();
        },

        onAwardFieldChanged: function () {
            if (this.getView().getModel("bidUi").getProperty("/editMode")) {
                UnsavedChangesGuard.activate("bid-action", "Bid Action or Award Offer");
            }
        },

        onSaveAwardOffer: function () {
            var oView = this.getView();
            var oContext = oView.getBindingContext();
            if (!oContext || !oView.getModel("awardEdit").getProperty("/exists")) {
                MessageBox.error("The Award Offer could not be resolved.");
                return;
            }
            oView.setBusy(true);
            var oOperation = oContext.getModel().bindContext(
                "htr.e0006.bidconnect.cjbt.CjbtService.saveAwardOffer(...)",
                oContext
            );
            this._setAwardParameters(oOperation);
            oOperation.execute()
                .then(async function () {
                    MessageToast.show("Award Offer saved successfully.");
                    UnsavedChangesGuard.deactivate("bid-action");
                    oView.getModel("bidUi").setProperty("/editMode", false);
                    await this._loadBidExtraData(this._sBidKey);
                    await this._loadAwardRequisitionOptions();
                    this._refreshParentBidLists();
                }.bind(this))
                .catch(function (oError) {
                    MessageBox.error("Failed to save Award Offer: " + oError.message);
                })
                .finally(function () {
                    oView.setBusy(false);
                });
        },

        _filterReasons: function (sActionId) {
            var oActionModel = this.getView().getModel("bidAction");
            var aPairs = oActionModel.getProperty("/availablePairs") || [];
            var aReasons = aPairs.filter(function (oPair) {
                return String(oPair.actionId) === String(sActionId || "");
            }).map(function (oPair) {
                return {
                    reasonId: String(oPair.reasonId),
                    reasonCode: oPair.reasonCode,
                    description: oPair.reasonDescription,
                    displayText: oPair.reasonCode + " - " + oPair.reasonDescription,
                    displayOrder: Number(oPair.reasonDisplayOrder != null ? oPair.reasonDisplayOrder : (oPair.displayOrder || 0)),
                    commentRequired: Boolean(oPair.commentRequired),
                    actionType: Number(oPair.actionType),
                    awardDispositionStatus: Number(oPair.awardDispositionStatus || 0),
                    awardDispositionDescription: oPair.awardDispositionDescription || ""
                };
            }).sort(function (a, b) {
                return a.displayOrder - b.displayOrder || a.reasonCode.localeCompare(b.reasonCode);
            });
            // Add placeholder so Select doesn't auto-pick first real item
            aReasons.unshift({ reasonId: "", reasonCode: "", description: "", displayText: "-- Select Reason --", displayOrder: -1, commentRequired: false, actionType: 0, awardDispositionStatus: 0, awardDispositionDescription: "" });
            oActionModel.setProperty("/availableReasons", aReasons);
            oActionModel.setProperty("/reasonRequired", aReasons.length > 1);
            return aReasons;
        },

        onActionChange: function (oEvent) {
            var sActionId = oEvent.getSource().getSelectedKey();
            var oActionModel = this.getView().getModel("bidAction");
            var aActions = oActionModel.getProperty("/availableActions") || [];
            var oAction = aActions.find(function (oItem) {
                return String(oItem.actionId) === String(sActionId || "");
            });
            oActionModel.setProperty("/actionId", sActionId || "");
            oActionModel.setProperty("/selectedActionType", oAction ? Number(oAction.actionType) : null);
            oActionModel.setProperty("/reasonId", "");
            oActionModel.setProperty("/selectedReasonCode", "");
            oActionModel.setProperty("/awardDispositionStatus", 0);
            if (!this.getView().getModel("awardEdit").getProperty("/exists")) {
                this.getView().getModel("awardEdit").setProperty("/awardDispositionStatus", 0);
                this.getView().getModel("awardEdit").setProperty("/baseAwardDispositionStatus", 0);
                this.getView().getModel("awardEdit").setProperty("/awardDispositionDescription", "");
            }
            oActionModel.setProperty("/notesRequired", false);
            oActionModel.setProperty("/overridePriority", "");
            this._filterReasons(sActionId);
            if (oAction && (Number(oAction.actionType) === 40 || this.getView().getModel("awardEdit").getProperty("/exists"))) {
                this.getView().getModel("awardEdit").setProperty("/bidAction", oAction.description || "");
                this.getView().getModel("awardEdit").setProperty("/bidReason", "");
            }
            this._applyAwardActionDefaults();
            this.onActionFieldChanged();
        },

        onReasonChange: function (oEvent) {
            var sReasonId = oEvent.getSource().getSelectedKey();
            var oActionModel = this.getView().getModel("bidAction");
            var aReasons = oActionModel.getProperty("/availableReasons") || [];
            var oReason = aReasons.find(function (oItem) {
                return String(oItem.reasonId) === String(sReasonId);
            });
            oActionModel.setProperty("/reasonId", sReasonId || "");
            oActionModel.setProperty("/selectedReasonCode", oReason ? oReason.reasonCode : "");
            oActionModel.setProperty("/awardDispositionStatus", oReason ? Number(oReason.awardDispositionStatus || 0) : 0);
            oActionModel.setProperty("/notesRequired", Boolean(oReason && oReason.commentRequired));
            if (oReason && (Number(oActionModel.getProperty("/selectedActionType")) === 40 || this.getView().getModel("awardEdit").getProperty("/exists"))) {
                this.getView().getModel("awardEdit").setProperty("/bidReason", oReason.description || "");
            }
            this._applyAwardActionDefaults();
            this.onActionFieldChanged();
        },

        onPriorityOverrideChange: function (oEvent) {
            var sValue = String(oEvent.getParameter("value") || "").trim().toUpperCase().slice(0, 3);
            var oInput = oEvent.getSource();
            this.getView().getModel("bidAction").setProperty("/overridePriority", sValue);
            if (sValue && !/^[A-Z0-9]{1,3}$/.test(sValue)) {
                oInput.setValueState("Error");
                oInput.setValueStateText("Use 1 to 3 characters: A-Z or 0-9.");
            } else {
                oInput.setValueState("None");
            }
            this.onActionFieldChanged();
        },

        onActionFieldChanged: function () {
            if (this.getView().getModel("bidUi").getProperty("/editMode")) {
                UnsavedChangesGuard.activate("bid-action", "Bid Action");
            }
        },

        onEdit: async function () {
            var oUiModel = this.getView().getModel("bidUi");
            if (oUiModel.getProperty("/editMode")) {
              //  return;
            }
            var oActionModel = this.getView().getModel("bidAction");
            // Always resolve the transition catalog again when Edit is opened.
            // The current Action/Reason or wildcard configuration may have
            // changed since the Bidder page was first displayed.
            this.getView().setBusy(true);
            try {
                await this._loadAvailableActionOptions();
            } finally {
                this.getView().setBusy(false);
            }
            var bHasActions = (oActionModel.getProperty("/availableActions") || []).length > 0;
            var bHasAward = Boolean(this.getView().getModel("bidExtra").getProperty("/awardOffer/exists"));
            if (!bHasActions && !bHasAward) {
                MessageToast.show("No Bid Actions or Award Offer changes are currently available for this Bid.");
                return;
            }
            this._initializeActionForm();
            this._initializeAwardForm();
            oUiModel.setProperty("/editMode", true);
            await this._loadAwardRequisitionOptions();
            UnsavedChangesGuard.activate("bid-action", "Bid Action");
        },

        onCancelEdit: function () {
            this._initializeActionForm();
            this._initializeAwardForm();
            this.getView().getModel("bidUi").setProperty("/editMode", false);
            this._loadAwardRequisitionOptions();
            UnsavedChangesGuard.deactivate("bid-action");
        },

        onSubmitAction: function () {
            var oView = this.getView();
            if (!oView.getModel("bidUi").getProperty("/editMode")) {
                return;
            }
            var oActionModel = oView.getModel("bidAction");
            var sActionId = oActionModel.getProperty("/actionId");
            var sReasonId = oActionModel.getProperty("/reasonId");
            var sNotes = oActionModel.getProperty("/notes") || "";
            var iActionType = Number(oActionModel.getProperty("/selectedActionType"));
            var sOverridePriority = String(oActionModel.getProperty("/overridePriority") || "").trim().toUpperCase();

            if (!sActionId) {
                MessageBox.error("Please select an Action.");
                return;
            }
            if (oActionModel.getProperty("/reasonRequired") && !sReasonId) {
                MessageBox.error("Please select a Reason.");
                return;
            }
            if (oActionModel.getProperty("/notesRequired") && !sNotes.trim()) {
                MessageBox.error("Notes are required for the selected Reason.");
                return;
            }
            if (iActionType === 1 && !/^[A-Z0-9]{1,3}$/.test(sOverridePriority)) {
                MessageBox.error("Enter an Override Priority using 1 to 3 characters: A-Z or 0-9.");
                return;
            }
            var oAwardAllocationModel = oView.getModel("awardAllocation");
            var sAwardRequisitionKey = String(oAwardAllocationModel.getProperty("/selectedRequisitionKey") || "");
            var aAwardRequisitions = oAwardAllocationModel.getProperty("/options") || [];
            var oAwardRequisition = aAwardRequisitions.find(function (oItem) {
                return String(oItem.requisitionKey) === sAwardRequisitionKey;
            });
            if (iActionType === 40 && !oAwardRequisition) {
                MessageBox.error(aAwardRequisitions.length === 0
                    ? "No unallocated Requisitions remain for this Posting."
                    : "Select the Requisition that this Award will consume.");
                return;
            }
            if (iActionType === 40 && !this._validateAwardOfferForSubmit()) {
                return;
            }

            var oContext = oView.getBindingContext();
            if (!oContext) {
                MessageBox.error("The selected Bid could not be resolved.");
                return;
            }
  var oController = this;
           
            var oModel = oContext.getModel();
           var sBidId = oContext.getPath().match(/\(([^)]+)\)/)[1];

            var fnExecute = function () {
                oView.setBusy(true);
                var oOperation = oContext.getModel().bindContext(
                    "htr.e0006.bidconnect.cjbt.CjbtService.submitAction(...)",
                    oContext
                );
                oOperation.setParameter("actionId", Number(sActionId));
                oOperation.setParameter("reasonId", Number(sReasonId));
                oOperation.setParameter("notes", sNotes);
                oOperation.setParameter("overridePriority", iActionType === 1 ? sOverridePriority : null);
                this._setAwardParameters(oOperation);

                oOperation.execute()
                    .then(function () {
                        MessageToast.show(iActionType === 1
                            ? "Priority overridden and Bid sequence recalculated."
                            : iActionType === 40
                                ? "Bid awarded and Requisition allocated successfully."
                                : "Action submitted successfully.");
                        oActionModel.setData(this._emptyActionData());
                        UnsavedChangesGuard.deactivate("bid-action");
                        oView.getModel("bidUi").setProperty("/editMode", false);
                        this._refreshParentBidLists();
                        this._loadBidExtraData(this._sBidKey).then(function () {
                            return this._loadAwardRequisitionOptions();
                        }.bind(this));

            oController._getEmailPreview(this._sBidKey, iActionType, sReasonId);


                    }.bind(this))
                    .catch(function (oError) {
                        MessageBox.error("Failed to save action: " + oError.message);
                    })
                    .finally(function () {
                        oView.setBusy(false);
                    });
            }.bind(this);

            if (iActionType === 1) {
                var sCurrentPriority = String(oActionModel.getProperty("/currentPriority") || "Blank");
                MessageBox.warning(
                    "Override this Bid priority from " + sCurrentPriority + " to " + sOverridePriority +
                    "? This will recalculate the persisted Bid sequence for the complete Posting and will be recorded in Action History.",
                    {
                        title: "Confirm Priority Override",
                        actions: ["Override Priority", MessageBox.Action.CANCEL],
                        emphasizedAction: "Override Priority",
                        onClose: function (sAction) {
                            if (sAction === "Override Priority") fnExecute();
                        }
                    }
                );
                return;
            }

            if (iActionType === 40) {
                MessageBox.warning(
                    "Award this Bid to " + oAwardRequisition.requisitionId + " for Position " +
                    oAwardRequisition.positionId + "? The Requisition will be consumed and will no longer be available for another Award under this Posting.",
                    {
                        title: "Confirm Award Allocation",
                        actions: ["Award Bid", MessageBox.Action.CANCEL],
                        emphasizedAction: "Award Bid",
                        onClose: function (sAction) {
                            if (sAction === "Award Bid") fnExecute();
                        }
                    }
                );
                return;
            }

            fnExecute();

 

            
        },

        _refreshParentBidLists: function () {
            var oContext = this.getView().getBindingContext();
            if (oContext && typeof oContext.requestRefresh === "function") {
                oContext.requestRefresh().catch(function (oError) {
                    console.warn("[BidDetail] Unable to refresh Bid context after action:", oError);
                });
            }
            if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
                window.dispatchEvent(new CustomEvent("bidconnect:requisition-data-changed", {
                    detail: { requisitionKey: this._sRequisitionKey || "" }
                }));
            }
        },

        onToggleFullScreen: function () {
            FlexibleColumnLayoutState.toggleMidColumnFullScreen(this);
        },

        onClose: function () {
            UnsavedChangesGuard.confirmLeave(function () {
                this._closeBidderDetails();
            }.bind(this));
        },

        onResumeDownload: async function () {
            var oView = this.getView();
            var oModel = oView.getModel();
            var oBidExtraModel = oView.getModel("bidExtra");
            var sBidId = oBidExtraModel && oBidExtraModel.getProperty("/bidder/ID");
            if (!sBidId) return;

            try {
                var oOperation = oModel.bindContext("/downloadResume(...)");
                oOperation.setParameter("bidId", sBidId);
                await oOperation.execute();
                var oResult = oOperation.getBoundContext().getObject();
                if (oResult && oResult.contentBase64) {
                    // Trigger browser download from base64
                    var sMediaType = oResult.mediaType || "application/octet-stream";
                    var sFileName = oResult.fileName || "resume";
                    var byteChars = atob(oResult.contentBase64);
                    var byteNumbers = new Array(byteChars.length);
                    for (var i = 0; i < byteChars.length; i++) {
                        byteNumbers[i] = byteChars.charCodeAt(i);
                    }
                    var byteArray = new Uint8Array(byteNumbers);
                    var oBlob = new Blob([byteArray], { type: sMediaType });
                    var sUrl = URL.createObjectURL(oBlob);
                    var oLink = document.createElement("a");
                    oLink.href = sUrl;
                    oLink.download = sFileName;
                    document.body.appendChild(oLink);
                    oLink.click();
                    document.body.removeChild(oLink);
                    URL.revokeObjectURL(sUrl);
                } else {
                    sap.m.MessageBox.error("Resume content is not available.");
                }
            } catch (oError) {
                sap.m.MessageBox.error("Failed to download resume: " + (oError.message || ""));
            }
        },

        _closeBidderDetails: function () {
            this._setTwoColumnLayout();

            if (!this._sRequisitionKey) {
                window.history.back();
                return;
            }

            this.getOwnerComponent().getAppComponent().getRouter().navTo(
                "RequisitionsObjectPage",
                { RequisitionsKey: this._sRequisitionKey },
                true
            );
        },
_getEmailPreview: function (sBidId, iActionType, sReasonId) {
            var oController = this;
            var oContext = this.getView().getBindingContext();
            var oModel = oContext.getModel();

            console.log("[BidDetail] Calling CJBT.getEmailPreview with minimal params");

            // Simplified request - only 3 parameters
            var oPreviewOperation = oModel.bindContext(
                "/getEmailPreview(...)"
               // "/CjbtService.getEmailPreview(...)"
            );

           oPreviewOperation.setParameter("request", {
    bidId: sBidId,
    action: String(iActionType),
    reason: String(sReasonId)
});

            oPreviewOperation.execute().then(
                function (oResponse) {
                    console.log("[BidDetail] Email preview received");
                    var oPreview = oPreviewOperation.getBoundContext().getObject();
                    if (oPreview && oPreview.emailConfigured) {
                        oPreview.actionType = Number(iActionType);
                        oPreview.actionReasonId = Number(sReasonId);
                        if (String(oPreview.communicationMode || "REVIEW").toUpperCase() === "AUTO") {
                            oController._logEmailAutomatically(oPreview);
                        } else {
                            oController._showEmailDialog(oPreview);
                        }
                    }
                },
                function (oError) {
                    console.error("[BidDetail] Error getting email preview:", oError);
                    MessageBox.information("Submit successful, but email preview failed");
                }
            );
        },

        /**
         * SHOW EMAIL DIALOG
         */
        _showEmailDialog: function (oPreview) {
            var oController = this;

          
            // INPUT FIELDS
            var oSubjectInput = new Input({
                value: oPreview.renderedSubject,
                placeholder: "Email Subject",
                width: "100%"
            });

            var oToInput = new Input({
                value: oPreview.renderedTo,
                placeholder: "To",
                width: "100%",
                
                editable:false
            });

            var oCcInput = new Input({
                value: oPreview.renderedCc,
                placeholder: "Add CC addresses separated by semicolons",
                width: "100%",
                editable: true
            });

            var oBccInput = new Input({
                value: oPreview.renderedBcc,
                placeholder: "BCC",
                width: "100%",
                editable:false
            });

            // ✅ RICH TEXT EDITOR - User can format text!
            var oBodyEditor = new RichTextEditor({
                value: oPreview.renderedBodyHtml,
                width: "100%",
                height: "50vh",
                editorType: "TinyMCE4",  // Better editor
                showGroupFontFormat: true,
                showFontSelect: true,
                showColorPicker: true,
                // Toolbar options
                customToolbar: true,
                toolbar: [
                    ["Bold", "Italic", "Underline"],
                    ["JustifyLeft", "JustifyCenter", "JustifyRight"],
                    ["BulletList", "NumberedList"],
                    ["Link", "Unlink"],
                    ["Cut", "Copy", "Paste"]
                ]
            });

            // PREVIEW
            var oPreviewBox = new VBox({
                width: "100%",
                height: "300px",
                items: [
                    new HTML({
                        content: '<div style="border: 1px solid #ddd; padding: 15px; height: 280px; overflow: auto; background-color: #fafafa;">' +
                                oPreview.renderedBodyHtml +
                                '</div>'
                    })
                ]
            });

            // BUTTONS
            var oSendButton = new Button({
                text: "Send Email",
                type: "Emphasized",
                press: function () {
                    var oEditedData = {
                        bidId: oPreview.bidId,
                        templateId: oPreview.templateId,
                        actionType: oPreview.actionType,
                        actionReasonId: oPreview.actionReasonId,
                        variables: oPreview.variables,
                        renderedSubject: oSubjectInput.getValue(),
                        renderedBodyHtml: oBodyEditor.getValue(),  // ✅ Gets formatted HTML
                        renderedTo: oToInput.getValue(),
                        renderedCc: oCcInput.getValue(),
                        renderedBcc: oBccInput.getValue()
                    };

                    console.log("Sending email communication:", oEditedData);
                    oController._sendEmailCustom(oEditedData);
                    oDialog.close();
                }
            });

            var oSkipButton = new Button({
                text: "Skip",
                press: function () {
                    oDialog.close();
                }
            });
var oLeftForm = new sap.ui.layout.form.SimpleForm({
    editable: true,
    layout: "ResponsiveGridLayout",
    labelSpanXL: 12,
    labelSpanL: 12,
    labelSpanM: 12,
    labelSpanS: 12,
    adjustLabelSpan: false,
    emptySpanXL: 0,
    emptySpanL: 0,
    emptySpanM: 0,
    emptySpanS: 0,
    columnsXL: 1,
    columnsL: 1,
    columnsM: 1,
    singleContainerFullWidth: true,
    content: [
        new sap.m.Label({ text: "Subject", design: "Bold" }),
        oSubjectInput,

        new sap.m.Label({ text: "To", design: "Bold" }),
        oToInput,

        new sap.m.Label({ text: "CC", design: "Bold" }),
        oCcInput,

        new sap.m.Label({ text: "BCC", design: "Bold" }),
        oBccInput,

        new sap.m.Label({ text: "Email Body", design: "Bold" }),
        oBodyEditor
    ]
});

// Wrap inside a layout that supports clean side-by-side distribution
var oContent = new sap.m.HBox({
    width: "100%",
    justifyContent: "SpaceBetween",
    items: [
        // LEFT SIDE: Form Controls
        new sap.m.VBox({
            width: "100%",
            items: [oLeftForm]
        }),

        // // RIGHT SIDE: Preview Panel
        // new sap.m.VBox({
        //     width: "48%",
        //     items: [
        //         new sap.m.Label({ text: "Preview:", design: "Bold", class: "sapUiTinyMarginBottom" }),
        //         oPreviewBox
        //     ]
        // })
    ]
});


            var oDialog = new Dialog({
                title: "Review Email Communication - " + oPreview.templateName,
                content: [oContent],
                buttons: [oSendButton, oSkipButton],
                contentWidth: "95vw",
                contentHeight: "90vh",
                verticalScrolling: true,
                horizontalScrolling: false,
                afterClose: function () {
                    oDialog.destroy();
                }
            });

            this.getView().addDependent(oDialog);
            oDialog.open();
        


        },

        _logEmailAutomatically: function (oPreview) {
            var oData = {
                bidId: oPreview.bidId,
                templateId: oPreview.templateId,
                actionType: oPreview.actionType,
                actionReasonId: oPreview.actionReasonId,
                variables: oPreview.variables,
                renderedSubject: oPreview.renderedSubject,
                renderedBodyHtml: oPreview.renderedBodyHtml,
                renderedTo: oPreview.renderedTo,
                renderedCc: oPreview.renderedCc,
                renderedBcc: oPreview.renderedBcc
            };
            console.log("[BidDetail] Automatically sending configured email communication without review popup.");
            this._sendEmailCustom(oData, true);
        },

        /**
         * SEND EMAIL CUSTOM
         */
        _sendEmailCustom: function (oData, bSilent) {

;

  var oController = this;
            var oContext = this.getView().getBindingContext();
            var oModel = oContext.getModel();

            console.log("[BidDetail] Sending email communication through CJBT.sendEmailCustom");

            var oEmailOperation = oModel.bindContext(
                "/sendEmailCustom(...)"
            );

            oEmailOperation.setParameter("request", oData);

            oEmailOperation.execute().then(
                function (oResponse) {
                    console.log("[BidDetail] Email communication sent successfully");
                    var oResult = oEmailOperation.getBoundContext().getObject();
                    
                    if (!bSilent) {
                        MessageBox.success(oResult.message || "Email sent successfully.");
                    }
                },
                function (oError) {
                    console.error("[BidDetail] Error sending email:", oError);
                    MessageBox.error("Failed to send email communication");
                }
            );


                  },


    });
});
