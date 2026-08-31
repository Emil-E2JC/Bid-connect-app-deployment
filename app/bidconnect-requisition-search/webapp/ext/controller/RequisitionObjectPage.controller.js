sap.ui.define([
    "sap/ui/core/mvc/ControllerExtension",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/UnsavedChangesGuard"
], function (ControllerExtension, Filter, FilterOperator, UnsavedChangesGuard) {
    "use strict";

    return ControllerExtension.extend("htr.e0006.bidconnect.requisitionsearch.ext.controller.RequisitionObjectPage", {
        override: {
            onInit: function () {
                this._boundExternalRequisitionRefresh = this._onExternalRequisitionRefresh.bind(this);
                if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
                    window.addEventListener("bidconnect:requisition-data-changed", this._boundExternalRequisitionRefresh);
                }
            },

            onExit: function () {
                if (this._boundExternalRequisitionRefresh && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
                    window.removeEventListener("bidconnect:requisition-data-changed", this._boundExternalRequisitionRefresh);
                }
                this._boundExternalRequisitionRefresh = null;
            },

            routing: {
                onBeforeNavigation: function () {
                    return UnsavedChangesGuard.beforeNavigation();
                }
            },

            onPageReady: function () {
                var oStatusState = this.base.getAppComponent().getModel("requisitionStatusMaintenance");
                if (oStatusState) {
                    oStatusState.setData({ overrideAllowed: false, baseAwardDispositionStatus: "", awardDispositionStatus: "", awardDispositionItems: [], filteredAwardDispositionItems: [], allowedMappings: [], statusItems: [], statusCode: "", statusReasonCode: "", reasonItems: [] });
                }
                var oAwardState = this.base.getAppComponent().getModel("requisitionAwardMaintenance");
                if (oAwardState) {
                    oAwardState.setData(this._emptyRequisitionAwardMaintenanceData());
                }
                this._setEditMode(false);
                this._applyPageState();
                this._loadAdditionalLocations();
                this._loadBidCodeEligibility();
                this._loadRequisitionStatusMaintenance();
                this._loadRequisitionAwardMaintenance();
                this._autoSelectPreferredPosting();
            }
        },

        _onExternalRequisitionRefresh: function (oEvent) {
            var oContext = this.base.getView().getBindingContext();
            if (!oContext || !/^\/Requisitions\(/.test(oContext.getPath())) return;
            // Skip refresh if triggered by our own save action (edit mode already exited).
            // The list binding refresh will handle the data update.
            var oPageState = this.base.getAppComponent().getModel("requisitionPageState");
            if (oPageState && !oPageState.getProperty("/editMode")) return;
            var sCurrentKey = String(oContext.getProperty("ID") || "");
            var sChangedKey = String(oEvent && oEvent.detail && oEvent.detail.requisitionKey || "");
            if (sChangedKey && sCurrentKey && sChangedKey !== sCurrentKey) return;
            this._refreshCurrentRequisition();
        },

        _refreshCurrentRequisition: async function () {
            if (this._requisitionRefreshInFlight) return this._requisitionRefreshInFlight;
            var oView = this.base.getView();
            var oContext = oView.getBindingContext();
            if (!oContext || !/^\/Requisitions\(/.test(oContext.getPath())) return;

            this._requisitionRefreshInFlight = (async function () {
                try {
                    if (typeof oContext.requestRefresh === "function") {
                        await oContext.requestRefresh();
                    }
                    await Promise.all([
                        this._loadRequisitionStatusMaintenance(),
                        this._loadRequisitionAwardMaintenance(),
                        this._loadAdditionalLocations(),
                        this._loadBidCodeEligibility(),
                        this._autoSelectPreferredPosting()
                    ]);
                    this._applyPageState();
                    this._rebindBidTable();
                } catch (oError) {
                    console.warn("[RequisitionObjectPage] Requisition refresh failed:", oError);
                } finally {
                    this._requisitionRefreshInFlight = null;
                }
            }.bind(this))();
            return this._requisitionRefreshInFlight;
        },

        // ─── Page State ──────────────────────────────────────────────────────
        _getPageState: function () {
            return this.base.getAppComponent().getModel("requisitionPageState");
        },

        _setEditMode: function (bEditMode) {
            var oModel = this._getPageState();
            oModel.setProperty("/editMode", Boolean(bEditMode));
            if (!bEditMode) {
                oModel.setProperty("/draftEditMode", false);
                oModel.setProperty("/bidCodeOnlyEditMode", false);
                oModel.setProperty("/bidCodeEditable", false);
                oModel.setProperty("/statusOverrideEditable", false);
                oModel.setProperty("/awardDetailsEditable", false);
                UnsavedChangesGuard.deactivate("requisition-edit");
            }
        },

        _applyPageState: function () {
            var oContext = this.base.getView().getBindingContext();
            if (!oContext || !/^\/Requisitions\(/.test(oContext.getPath())) return;

            var oModel = this._getPageState();
            var sStatus = oContext.getProperty("status");
            var sApprovalStatus = oContext.getProperty("approvalStatus");
            var bIsDraft = sStatus === "Draft";
            var oStatusState = this.base.getAppComponent().getModel("requisitionStatusMaintenance");
            var bStatusOverrideAllowed = Boolean(oStatusState && oStatusState.getProperty("/overrideAllowed"));
            var oAwardState = this.base.getAppComponent().getModel("requisitionAwardMaintenance");
            var bHasActiveAward = Boolean(oAwardState && oAwardState.getProperty("/hasActiveAward"));
            var bApproved = sApprovalStatus === "Approved";
            var bOpenApproved = sStatus === "Open" && bApproved;
            var bNoActivePosting = Number(oContext.getProperty("activePostingsCount") || 0) === 0;
            var bCanEdit = sStatus !== "Draft" && sStatus !== "Cancelled" && sStatus !== "Closed" && sStatus !== "ReleasedURA" && bApproved && (bOpenApproved || bStatusOverrideAllowed || bNoActivePosting);
            var bEditMode = bCanEdit && Boolean(oModel.getProperty("/editMode"));
            // Allow editing Requisition Details fields (including Bid Code) when no active posting
            var bDraftEditMode = bEditMode && bNoActivePosting;

            oModel.setProperty("/canEdit", bCanEdit);
            oModel.setProperty("/editMode", bEditMode);
            oModel.setProperty("/draftEditMode", bDraftEditMode);
            oModel.setProperty("/bidCodeOnlyEditMode", false);
            oModel.setProperty("/bidCodeEditable", bDraftEditMode);
            // Status/Reason are editable only when the current Award Disposition explicitly allows overrides.
            // Keep this separate from general edit mode so Bid Code-only maintenance never exposes fixed status fields.
            oModel.setProperty("/statusOverrideEditable", false);
            // Contract Section / How Filled / Other Agreement are Award-owned fields.
            // Direct Requisition maintenance is allowed only while a real active Award
            // is linked, so both pages continue to represent one persisted state.
            oModel.setProperty("/awardDetailsEditable", bDraftEditMode);
            oModel.setProperty("/showPostings", !bIsDraft);
            oModel.setProperty("/showBidList", !bIsDraft);
        },


        _loadStatusReasonOptions: async function (sStatusCode) {
            var oState = this.base.getAppComponent().getModel("requisitionStatusMaintenance");
            var iStatusCode = Number(sStatusCode);
            if (!oState || !Number.isFinite(iStatusCode)) {
                if (oState) oState.setProperty("/reasonItems", []);
                return;
            }

            var aMappings = oState.getProperty("/allowedMappings") || [];
            var mReasons = {};
            aMappings.filter(function (oRow) {
                return Number(oRow.ReqStat) === iStatusCode;
            }).forEach(function (oRow) {
                var sKey = String(oRow.ReqStatReas || "");
                if (!sKey || mReasons[sKey]) return;
                mReasons[sKey] = {
                    ReqStat: Number(oRow.ReqStat),
                    ReqStatReas: sKey,
                    ReqStatReasDesc: oRow.ReqStatReasDesc || ""
                };
            });
            var sSelectedAwardDisposition = String(oState.getProperty('/awardDispositionStatus') || '').trim();
            var oSelectedMapping = aMappings.find(function (oRow) {
                return String(oRow.AwardDispStat) === sSelectedAwardDisposition && Number(oRow.ReqStat) === iStatusCode;
            });
            if (oSelectedMapping && String(oSelectedMapping.ReqStatReas || '').trim()) {
                var sMappedReason = String(oSelectedMapping.ReqStatReas);
                if (!mReasons[sMappedReason]) {
                    mReasons[sMappedReason] = {
                        ReqStat: Number(oSelectedMapping.ReqStat),
                        ReqStatReas: sMappedReason,
                        ReqStatReasDesc: oSelectedMapping.ReqStatReasDesc || ''
                    };
                }
            }
            var oContext = this.base.getView().getBindingContext();
            var sCurrentReason = oContext && String(oContext.getProperty("requisitionStatusReasonCode") || "").trim();
            if (sCurrentReason && !mReasons[sCurrentReason] && Number(oContext.getProperty("requisitionStatusCode")) === iStatusCode) {
                mReasons[sCurrentReason] = {
                    ReqStat: iStatusCode,
                    ReqStatReas: sCurrentReason,
                    ReqStatReasDesc: oContext.getProperty("requisitionStatusReasonDescription") || ""
                };
            }
            var aItems = Object.keys(mReasons).map(function (sKey) { return mReasons[sKey]; });
            aItems.sort(function (a, b) {
                return String(a.ReqStatReas || "").localeCompare(String(b.ReqStatReas || ""), undefined, { numeric: true });
            });
            oState.setProperty("/reasonItems", aItems);
        },

        _requestStatusGovernanceCollection: async function (sPath, sSelect, iMax) {
            var oBinding = this.base.getView().getModel().bindList(sPath, null, null, null, { $select: sSelect });
            try {
                var aContexts = await oBinding.requestContexts(0, iMax || 1000);
                return aContexts.map(function (oCtx) { return oCtx.getObject(); });
            } finally {
                if (oBinding && typeof oBinding.destroy === "function") oBinding.destroy();
            }
        },

        _loadSelectableStatusMappings: async function (iBaseAwardDisposition) {
            var oState = this.base.getAppComponent().getModel("requisitionStatusMaintenance");
            if (!oState) return;

            var aResults = await Promise.all([
                this._requestStatusGovernanceCollection("/AwardDispositions", "AwardDispStat,AwardDispStatDesc,ReqStat,ReqStatReas,Selectable", 300),
                this._requestStatusGovernanceCollection("/NextAvailableAwardDispositions", "CurrentStatus,NextStatus,Selectable", 1500),
                this._requestStatusGovernanceCollection("/RequisitionStatuses", "ReqStat,ReqStatDesc", 100),
                this._requestStatusGovernanceCollection("/RequisitionStatusReasons", "ReqStat,ReqStatReas,ReqStatReasDesc", 300)
            ]);
            var aAwardDispositions = aResults[0] || [];
            var aTransitions = aResults[1] || [];
            var aStatuses = aResults[2] || [];
            var aReasons = aResults[3] || [];
            var bHasBase = Number.isFinite(Number(iBaseAwardDisposition));
            var iBase = bHasBase ? Number(iBaseAwardDisposition) : null;
            var mTransitionTargets = {};
            if (bHasBase) {
                aTransitions.filter(function (oRow) {
                    return Number(oRow.CurrentStatus) === iBase && String(oRow.Selectable || "").trim().toUpperCase() === "Y";
                }).forEach(function (oRow) {
                    mTransitionTargets[String(Number(oRow.NextStatus))] = true;
                });
            }

            var mStatusDesc = {};
            aStatuses.forEach(function (oRow) { mStatusDesc[String(Number(oRow.ReqStat))] = oRow.ReqStatDesc || ""; });
            var mReasonDesc = {};
            aReasons.forEach(function (oRow) {
                mReasonDesc[String(Number(oRow.ReqStat)) + "|" + String(oRow.ReqStatReas || "")] = oRow.ReqStatReasDesc || "";
            });

            var aAllowedAwards = aAwardDispositions.filter(function (oRow) {
                if (String(oRow.Selectable || "").trim().toUpperCase() !== "Y") return false;
                var iTarget = Number(oRow.AwardDispStat);
                if (!bHasBase) return true;
                return iTarget === iBase || Boolean(mTransitionTargets[String(iTarget)]);
            }).map(function (oRow) {
                return Object.assign({}, oRow, {
                    AwardDispStat: Number(oRow.AwardDispStat),
                    ReqStat: Number(oRow.ReqStat),
                    displayText: String(oRow.AwardDispStat) + " - " + (oRow.AwardDispStatDesc || ""),
                    ReqStatDesc: mStatusDesc[String(Number(oRow.ReqStat))] || "",
                    ReqStatReasDesc: mReasonDesc[String(Number(oRow.ReqStat)) + "|" + String(oRow.ReqStatReas || "")] || ""
                });
            }).filter(function (oRow) {
                return Number.isFinite(oRow.ReqStat) && String(oRow.ReqStatReas || "").trim();
            }).sort(function (a, b) { return Number(a.AwardDispStat) - Number(b.AwardDispStat); });

            var mStatuses = {};
            aAllowedAwards.forEach(function (oRow) {
                var sKey = String(oRow.ReqStat);
                if (!mStatuses[sKey]) {
                    mStatuses[sKey] = { ReqStat: Number(oRow.ReqStat), ReqStatDesc: oRow.ReqStatDesc || "" };
                }
            });
            var aStatusItems = Object.keys(mStatuses).map(function (sKey) { return mStatuses[sKey]; });
            aStatusItems.sort(function (a, b) { return Number(a.ReqStat) - Number(b.ReqStat); });

            oState.setProperty("/allowedMappings", aAllowedAwards);
            oState.setProperty("/awardDispositionItems", aAllowedAwards);
            oState.setProperty("/filteredAwardDispositionItems", aAllowedAwards);
            oState.setProperty("/statusItems", aStatusItems);
        },

        _loadRequisitionStatusMaintenance: async function () {
            var oView = this.base.getView();
            var oContext = oView.getBindingContext();
            var oState = this.base.getAppComponent().getModel("requisitionStatusMaintenance");
            if (!oState) return;
            if (!oContext || !/^\/Requisitions\(/.test(oContext.getPath())) {
                oState.setData({ overrideAllowed: false, baseAwardDispositionStatus: "", awardDispositionStatus: "", awardDispositionItems: [], filteredAwardDispositionItems: [], allowedMappings: [], statusItems: [], statusCode: "", statusReasonCode: "", reasonItems: [] });
                return;
            }

            try {
                var aValues = await Promise.all([
                    oContext.requestProperty("requisitionStatusCode"),
                    oContext.requestProperty("requisitionStatusReasonCode"),
                    oContext.requestProperty("awardDispositionSelectable"),
                    oContext.requestProperty("allBiddersFinal"),
                    oContext.requestProperty("awardDispositionStatus")
                ]);
                var sStatusCode = aValues[0] == null ? "" : String(aValues[0]);
                var sReasonCode = aValues[1] == null ? "" : String(aValues[1]);
                var sAwardDisposition = aValues[4] == null ? "" : String(aValues[4]);
                var bOverrideAllowed = String(aValues[2] || "").trim().toUpperCase() === "Y" || Boolean(aValues[3]);
                oState.setProperty("/overrideAllowed", bOverrideAllowed);
                oState.setProperty("/baseAwardDispositionStatus", sAwardDisposition);
                oState.setProperty("/awardDispositionStatus", sAwardDisposition);
                oState.setProperty("/statusCode", sStatusCode);
                oState.setProperty("/statusReasonCode", sReasonCode);
                await this._loadSelectableStatusMappings(sAwardDisposition === "" ? NaN : Number(sAwardDisposition));
                await this._loadStatusReasonOptions(sStatusCode);
                this._applyPageState();
            } catch (oError) {
                console.warn("[RequisitionObjectPage] Unable to load Requisition Status governance:", oError);
                oState.setData({ overrideAllowed: false, baseAwardDispositionStatus: "", awardDispositionStatus: "", awardDispositionItems: [], filteredAwardDispositionItems: [], allowedMappings: [], statusItems: [], statusCode: "", statusReasonCode: "", reasonItems: [] });
            }
        },

        _emptyRequisitionAwardMaintenanceData: function () {
            return {
                hasActiveAward: false,
                awardId: "",
                awardStatus: "",
                employeeId: "",
                employeeSubArea: "",
                contractSection: "",
                howFilled: "",
                otherAgreement: "",
                originalContractSection: "",
                originalHowFilled: "",
                originalOtherAgreement: "",
                contractSections: [],
                filteredContractSections: [],
                howFilledOptions: [],
                filteredHowFilled: []
            };
        },

        _filterRequisitionAwardDetails: function () {
            var oState = this.base.getAppComponent().getModel("requisitionAwardMaintenance");
            if (!oState) return;
            var sContractSection = String(oState.getProperty("/contractSection") || "").trim();
            var sHowFilled = String(oState.getProperty("/howFilled") || "").trim();
            var aContracts = oState.getProperty("/contractSections") || [];
            var aHowFilled = oState.getProperty("/howFilledOptions") || [];

            var aFilteredContracts = aContracts.filter(function (oRow) {
                if (!oRow.key || !sHowFilled) return true;
                var aCodes = Array.isArray(oRow.howFilledCodes) ? oRow.howFilledCodes.map(String) : [];
                return aCodes.indexOf("") >= 0 || aCodes.indexOf(sHowFilled) >= 0;
            });
            oState.setProperty("/filteredContractSections", aFilteredContracts);

            var oSelectedContract = aContracts.find(function (oRow) {
                return String(oRow.key || "") === sContractSection;
            });
            var aContractHowFilled = oSelectedContract && Array.isArray(oSelectedContract.howFilledCodes)
                ? oSelectedContract.howFilledCodes.map(String) : [];
            var bWildcard = aContractHowFilled.indexOf("") >= 0;
            var aFilteredHowFilled = aHowFilled.filter(function (oRow) {
                if (!oRow.key || !sContractSection || bWildcard) return true;
                return aContractHowFilled.indexOf(String(oRow.key)) >= 0;
            });
            oState.setProperty("/filteredHowFilled", aFilteredHowFilled);
        },

        _loadRequisitionAwardMaintenance: async function () {
            var oView = this.base.getView();
            var oContext = oView.getBindingContext();
            var oState = this.base.getAppComponent().getModel("requisitionAwardMaintenance");
            if (!oState) return;
            if (!oContext || !/^\/Requisitions\(/.test(oContext.getPath())) {
                oState.setData(this._emptyRequisitionAwardMaintenanceData());
                this._applyPageState();
                return;
            }

            var sRequisitionKey = String(oContext.getProperty("ID") || "");
            var oInitial = this._emptyRequisitionAwardMaintenanceData();
            oInitial.contractSection = String(oContext.getProperty("contractSection") || "");
            oInitial.howFilled = oContext.getProperty("howFilled") == null ? "" : String(oContext.getProperty("howFilled"));
            oInitial.otherAgreement = String(oContext.getProperty("otherAgreement") || "");
            oState.setData(oInitial);
            if (!sRequisitionKey) {
                this._applyPageState();
                return;
            }

            var oModel = oView.getModel();
            var aAwardContexts = [];
            var oAwardBinding;
            try {
                oAwardBinding = oModel.bindList("/AwardOffers", null, null, [
                    new Filter("requisition_ID", FilterOperator.EQ, sRequisitionKey),
                    new Filter("allocationStatus", FilterOperator.EQ, "Active"),
                    new Filter("isDeleted", FilterOperator.EQ, false)
                ], { $select: "ID,awardId,status,employee_employeeId,contractSection,howFilled,otherAgreement" });
                aAwardContexts = await oAwardBinding.requestContexts(0, 5);
            } catch (oAwardError) {
                console.warn("[RequisitionObjectPage] Unable to resolve active Award details:", oAwardError);
            } finally {
                if (oAwardBinding && typeof oAwardBinding.destroy === "function") oAwardBinding.destroy();
            }

            var sEmployeeSubArea = "";
            if (aAwardContexts.length === 1) {
                var oAward = aAwardContexts[0].getObject() || {};
                var sEmployeeId = String(oAward.employee_employeeId || "").trim();
                if (sEmployeeId) {
                    var oEmployeeBinding;
                    try {
                        oEmployeeBinding = oModel.bindList("/Employees", null, null, [
                            new Filter("employeeId", FilterOperator.EQ, sEmployeeId)
                        ], { $select: "employeeId,personnelSubArea" });
                        var aEmployeeContexts = await oEmployeeBinding.requestContexts(0, 2);
                        if (aEmployeeContexts[0]) {
                            sEmployeeSubArea = String(aEmployeeContexts[0].getProperty("personnelSubArea") || "").trim();
                        }
                    } catch (oEmployeeError) {
                        console.warn("[RequisitionObjectPage] Unable to resolve Award bidder Personnel Subarea:", oEmployeeError);
                    } finally {
                        if (oEmployeeBinding && typeof oEmployeeBinding.destroy === "function") oEmployeeBinding.destroy();
                    }
                }
                oState.setProperty("/hasActiveAward", true);
                oState.setProperty("/awardId", String(oAward.awardId || oAward.ID || ""));
                oState.setProperty("/awardStatus", String(oAward.status || ""));
                oState.setProperty("/employeeId", sEmployeeId);
                oState.setProperty("/employeeSubArea", sEmployeeSubArea);
                var sResolvedContractSection = String(oAward.contractSection || oInitial.contractSection || "");
                var sResolvedHowFilled = oAward.howFilled == null || String(oAward.howFilled).trim() === "" ? oInitial.howFilled : String(oAward.howFilled);
                var sResolvedOtherAgreement = String(oAward.otherAgreement || oInitial.otherAgreement || "");
                oState.setProperty("/contractSection", sResolvedContractSection);
                oState.setProperty("/howFilled", sResolvedHowFilled);
                oState.setProperty("/otherAgreement", sResolvedOtherAgreement);
                oState.setProperty("/originalContractSection", sResolvedContractSection);
                oState.setProperty("/originalHowFilled", sResolvedHowFilled);
                oState.setProperty("/originalOtherAgreement", sResolvedOtherAgreement);
            } else {
                oState.setProperty("/hasActiveAward", false);
                oState.setProperty("/contractSection", oInitial.contractSection);
                oState.setProperty("/howFilled", oInitial.howFilled);
                oState.setProperty("/otherAgreement", oInitial.otherAgreement);
                oState.setProperty("/originalContractSection", oInitial.contractSection);
                oState.setProperty("/originalHowFilled", oInitial.howFilled);
                oState.setProperty("/originalOtherAgreement", oInitial.otherAgreement);
            }

            // Always load master data for Contract Section and How Filled picklists
            var aResults = await Promise.all([
                this._requestStatusGovernanceCollection("/HowFilledOptions", "HowFilledCd,HowFilledDesc", 300),
                this._requestStatusGovernanceCollection("/ContractSections", "ID,PrsnlSubArea,ContractSectionCd,ObsoleteCd,HowFilledCd", 2000)
            ]);
            var aHowFilledMaster = aResults[0] || [];
            var aContractMaster = aResults[1] || [];
            var matchesSubArea = function (vConfigured) {
                if (!sEmployeeSubArea) return true;
                var sConfigured = String(vConfigured == null ? "" : vConfigured).trim();
                return sConfigured === "*" || sConfigured === sEmployeeSubArea;
            };
            var aRows = aContractMaster.filter(function (oRow) {
                return String(oRow.ObsoleteCd || "").trim().toUpperCase() !== "X" && matchesSubArea(oRow.PrsnlSubArea);
            }).sort(function (a, b) {
                return Number(a.ID || 0) - Number(b.ID || 0) || String(a.ContractSectionCd || "").localeCompare(String(b.ContractSectionCd || ""), undefined, { numeric: true });
            });

            var mContractByCode = {};
            var mAllowedHowFilled = {};
            var bWildcardHowFilled = false;
            aRows.forEach(function (oRow) {
                var sCode = String(oRow.ContractSectionCd || "").trim();
                if (!sCode) return;
                if (!mContractByCode[sCode]) {
                    mContractByCode[sCode] = { key: sCode, ContractSectionCd: sCode, subAreas: [], howFilledCodes: [] };
                }
                var sSubArea = String(oRow.PrsnlSubArea == null ? "" : oRow.PrsnlSubArea).trim();
                if (sSubArea && mContractByCode[sCode].subAreas.indexOf(sSubArea) < 0) mContractByCode[sCode].subAreas.push(sSubArea);
                var sHowFilled = oRow.HowFilledCd == null ? "" : String(oRow.HowFilledCd).trim();
                if (mContractByCode[sCode].howFilledCodes.indexOf(sHowFilled) < 0) mContractByCode[sCode].howFilledCodes.push(sHowFilled);
                if (sHowFilled) mAllowedHowFilled[sHowFilled] = true;
                else bWildcardHowFilled = true;
            });

            var aContracts = Object.keys(mContractByCode).map(function (sCode) {
                var oGrouped = mContractByCode[sCode];
                oGrouped.displayText = sCode + (oGrouped.subAreas.length ? " - Subarea " + oGrouped.subAreas.join(", ") : "");
                return oGrouped;
            }).sort(function (a, b) {
                return String(a.ContractSectionCd).localeCompare(String(b.ContractSectionCd), undefined, { numeric: true });
            });
            aContracts.unshift({ key: "", ContractSectionCd: "", subAreas: [], howFilledCodes: [], displayText: "-- Select Contract Section --" });

            var sCurrentHowFilled = oState.getProperty("/howFilled") || oInitial.howFilled || "";
            var aHowFilled = aHowFilledMaster.filter(function (oRow) {
                var sCode = String(oRow.HowFilledCd == null ? "" : oRow.HowFilledCd).trim();
                return bWildcardHowFilled || Boolean(mAllowedHowFilled[sCode]) || sCode === sCurrentHowFilled;
            }).map(function (oRow) {
                return {
                    key: String(oRow.HowFilledCd),
                    HowFilledCd: Number(oRow.HowFilledCd),
                    HowFilledDesc: oRow.HowFilledDesc || "",
                    displayText: String(oRow.HowFilledCd) + " - " + (oRow.HowFilledDesc || "")
                };
            }).sort(function (a, b) { return Number(a.HowFilledCd) - Number(b.HowFilledCd); });
            aHowFilled.unshift({ key: "", HowFilledCd: "", HowFilledDesc: "", displayText: "-- Select How Filled --" });

            oState.setProperty("/contractSections", aContracts);
            oState.setProperty("/howFilledOptions", aHowFilled);
            this._filterRequisitionAwardDetails();
            this._applyPageState();
        },

        _loadBidCodeEligibility: async function () {
            var oView = this.base.getView();
            var oContext = oView.getBindingContext();
            var oEligibility = this.base.getAppComponent().getModel("bidCodeEligibility");
            if (!oEligibility) return;

            oEligibility.setProperty("/loading", true);
            try {
                if (!oContext || !/^\/Requisitions\(/.test(oContext.getPath())) {
                    oEligibility.setData({ loading: false, items: [], suggestedBidCode: "", candidateCount: 0, returnedCount: 0, matchLevel: "NONE", message: "", hasCandidates: false });
                    return;
                }

                var oOperation = oView.getModel().bindContext(
                    oContext.getPath() + "/htr.e0006.bidconnect.cjbt.CjbtService.getEligibleBidCodes(...)"
                );
                await oOperation.execute();
                var oResult = oOperation.getBoundContext().getObject() || {};
                var aItems = [];
                try {
                    aItems = JSON.parse(oResult.candidatesJson || "[]");
                } catch (oParseError) {
                    console.warn("[RequisitionObjectPage] Unable to parse Bid Code candidates:", oParseError);
                }

                oEligibility.setData({
                    loading: false,
                    items: aItems,
                    suggestedBidCode: oResult.suggestedBidCode || "",
                    candidateCount: Number(oResult.candidateCount || 0),
                    returnedCount: Number(oResult.returnedCount || aItems.length),
                    matchLevel: oResult.matchLevel || "NONE",
                    message: oResult.message || "",
                    hasCandidates: aItems.length > 0
                });

                var oBidCode = oView.byId(oView.getId() + "--fe::CustomSubSection::RequisitionDetails--SearchInputBidCode");
                if (oBidCode) {
                    oBidCode.setSelectedKey(oContext.getProperty("bidCode") || oResult.suggestedBidCode || "");
                }
            } catch (oError) {
                console.warn("[RequisitionObjectPage] Unable to load related Bid Codes:", oError);
                oEligibility.setData({
                    loading: false,
                    items: [],
                    suggestedBidCode: "",
                    candidateCount: 0,
                    returnedCount: 0,
                    matchLevel: "NONE",
                    message: "Related Bid Codes could not be loaded. Refresh the Requisition and try again.",
                    hasCandidates: false
                });
            }
        },

        // ─── Edit Actions ────────────────────────────────────────────────────
        onPressEdit: function () {
            var oContext = this.base.getView().getBindingContext();
            if (!oContext) return;
            var oStatusState = this.base.getAppComponent().getModel("requisitionStatusMaintenance");
            var bOverrideAllowed = Boolean(oStatusState && oStatusState.getProperty("/overrideAllowed"));
            var sStatus = oContext.getProperty("status");
            var bOpenApproved = sStatus === "Open" && oContext.getProperty("approvalStatus") === "Approved";
            var bNoActivePosting = Number(oContext.getProperty("activePostingsCount") || 0) === 0;
            if (sStatus === "Draft" || sStatus === "Cancelled") return;
            if (!bOpenApproved && !bNoActivePosting && !(oContext.getProperty("approvalStatus") === "Approved" && bOverrideAllowed)) return;
            this._setEditMode(true);
            this._applyPageState();
            UnsavedChangesGuard.activate("requisition-edit", "Requisition");
        },

        onPressCancelEdit: function () {
            this._restoreFormValues();
            this._loadRequisitionStatusMaintenance();
            this._setEditMode(false);
            this._applyPageState();
        },

        // ─── Auto-Select Posting + Create Posting Visibility ─────────────────
        _autoSelectPreferredPosting: async function () {
            var oContext = this.base.getView().getBindingContext();
            if (!oContext || !/^\/Requisitions\(/.test(oContext.getPath())) return;

            var sRequisitionId = oContext.getProperty("ID");
            if (!sRequisitionId) return;

            var sStatus = oContext.getProperty("status");
            var sApprovalStatus = oContext.getProperty("approvalStatus");
            var bCanCreatePosting = sStatus === "Open" && sApprovalStatus === "Approved";

            // If already selected for this requisition, keep it
            var oPostingState = this.base.getAppComponent().getModel("postingBids");
            if (oPostingState.getProperty("/postingKey") &&
                oPostingState.getProperty("/requisitionKey") === sRequisitionId) {
                return;
            }

            try {
                var oModel = this.base.getView().getModel();

                // Step 1: Get linked posting IDs
                var oLinkBinding = oModel.bindList("/PostingRequisitions", null, null, [
                    new Filter("requisition_ID", FilterOperator.EQ, sRequisitionId),
                    new Filter("isDeleted", FilterOperator.EQ, false)
                ], { $select: "posting_ID" });
                var aLinkContexts = await oLinkBinding.requestContexts(0, 50);
                var aPostingIds = aLinkContexts
                    .map(function (oCtx) { return oCtx.getProperty("posting_ID"); })
                    .filter(Boolean);
                oLinkBinding.destroy();

                if (aPostingIds.length === 0) {
                    oPostingState.setProperty("/requisitionKey", sRequisitionId);
                    oPostingState.setProperty("/postingKey", "");
                    this._getPageState().setProperty("/showCreatePosting", bCanCreatePosting);
                    return;
                }

                // Step 2: Read those postings
                var aFilters = aPostingIds.length === 1
                    ? [new Filter("ID", FilterOperator.EQ, aPostingIds[0]), new Filter("isDeleted", FilterOperator.EQ, false)]
                    : [new Filter({ filters: aPostingIds.map(function (id) { return new Filter("ID", FilterOperator.EQ, id); }), and: false }), new Filter("isDeleted", FilterOperator.EQ, false)];

                var oPostingBinding = oModel.bindList("/Postings", null, null, aFilters, {
                    $select: "ID,postingId,status,beginDate"
                });
                var aPostingContexts = await oPostingBinding.requestContexts(0, 50);
                var aPostings = aPostingContexts
                    .map(function (oCtx) { return oCtx.getObject(); })
                    .sort(function (a, b) {
                        var activeOrder = Number(b.status === "Active") - Number(a.status === "Active");
                        return activeOrder !== 0 ? activeOrder : String(b.beginDate || "").localeCompare(String(a.beginDate || ""));
                    });
                oPostingBinding.destroy();

                var bHasActive = aPostings.some(function (p) { return p.status === "Active"; });
                this._getPageState().setProperty("/showCreatePosting", bCanCreatePosting && !bHasActive);

                if (aPostings.length > 0) {
                    oPostingState.setProperty("/requisitionKey", sRequisitionId);
                    oPostingState.setProperty("/postingKey", aPostings[0].ID);
                    oPostingState.setProperty("/postingId", aPostings[0].postingId || "");
                    oPostingState.setProperty("/postingStatus", aPostings[0].status || "");
                } else {
                    oPostingState.setProperty("/requisitionKey", sRequisitionId);
                    oPostingState.setProperty("/postingKey", "");
                }
                this._rebindBidTable();
            } catch (oError) {
                console.warn("[RequisitionObjectPage] Auto-select posting failed:", oError);
                oPostingState.setProperty("/requisitionKey", sRequisitionId);
                oPostingState.setProperty("/postingKey", "");
                this._getPageState().setProperty("/showCreatePosting", bCanCreatePosting);
            }
        },

        // ─── Rebind Bid List Table ────────────────────────────────────────────
        // Gets the inner table binding and applies the posting filter directly.
        _rebindBidTable: function () {
            var oTable = this.base.getView().byId("htr.e0006.bidconnect.requisitionsearch::RequisitionsObjectPage--fe::CustomSubSection::BidLists--BidListTable");
            if (!oTable) return;

            var sPostingKey = this.base.getAppComponent().getModel("postingBids").getProperty("/postingKey") || "";
            var EMPTY_UUID = "00000000-0000-0000-0000-000000000000";
            var oFilter = new Filter({
                filters: [
                    new Filter("posting_ID", FilterOperator.EQ, sPostingKey || EMPTY_UUID),
                    new Filter("isDeleted", FilterOperator.EQ, false)
                ],
                and: true
            });

            // Rebind the macro table so its beforeRebind handler applies the current
            // postingBids>/postingKey. Directly filtering the previous inner binding
            // can leave rows from the formerly selected Posting visible.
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
        },

        // ─── Additional Locations ────────────────────────────────────────────
        _loadAdditionalLocations: async function () {
            var oView = this.base.getView();
            var oContext = oView.getBindingContext();
            if (!oContext || !/^\/Requisitions\(/.test(oContext.getPath())) return;

            var sRequisitionId = oContext.getProperty("ID");
            var oMultiCombo = oView.byId("SearchMultiComboLocations");
            if (!sRequisitionId || !oMultiCombo) return;

            try {
                var oBinding = oView.getModel().bindList(
                    "/RequisitionFlexibleLocations", null, null,
                    [new Filter("requisition_ID", FilterOperator.EQ, sRequisitionId)],
                    { $select: "location_code" }
                );
                var aContexts = await oBinding.requestContexts(0, 100);
                oMultiCombo.setSelectedKeys(
                    aContexts.map(function (oCtx) { return oCtx.getProperty("location_code"); }).filter(Boolean).slice(0, 5)
                );
                oBinding.destroy();
            } catch (oError) {
                console.warn("[RequisitionObjectPage] Load locations failed:", oError);
            }
        },

        // ─── Restore Form (Cancel Edit) ─────────────────────────────────────
        _restoreFormValues: function () {
            var oView = this.base.getView();
            var oContext = oView.getBindingContext();
            if (!oContext) return;

            var oReasonCombo = oView.byId("SearchComboReasonForVacancy");
            var oWorkSchedule = oView.byId("SearchInputWorkSchedule");
            var oBidCode = oView.byId(oView.getId() + "--fe::CustomSubSection::RequisitionDetails--SearchInputBidCode");
            if (oReasonCombo) oReasonCombo.setSelectedKey(oContext.getProperty("reasonForVacancy_code") || "");
            if (oWorkSchedule) oWorkSchedule.setValue(oContext.getProperty("workSchedule") || "");
            if (oBidCode) oBidCode.setSelectedKey(oContext.getProperty("bidCode") || "");
            var oStatusState = this.base.getAppComponent().getModel("requisitionStatusMaintenance");
            if (oStatusState) {
                oStatusState.setProperty("/statusCode", String(oContext.getProperty("requisitionStatusCode") || ""));
                oStatusState.setProperty("/statusReasonCode", String(oContext.getProperty("requisitionStatusReasonCode") || ""));
            }
            var oAwardState = this.base.getAppComponent().getModel("requisitionAwardMaintenance");
            if (oAwardState) {
                oAwardState.setProperty("/contractSection", String(oContext.getProperty("contractSection") || ""));
                oAwardState.setProperty("/howFilled", oContext.getProperty("howFilled") == null ? "" : String(oContext.getProperty("howFilled")));
                oAwardState.setProperty("/otherAgreement", String(oContext.getProperty("otherAgreement") || ""));
                this._filterRequisitionAwardDetails();
            }
            this._loadAdditionalLocations();
        }
    });
});
