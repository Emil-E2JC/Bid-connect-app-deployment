sap.ui.define([
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "sap/ui/core/Fragment",
    "sap/ui/core/format/DateFormat",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Sorter",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/PostingBidTable"
], function (MessageToast, MessageBox, Fragment, DateFormat, JSONModel, Sorter, PostingBidTable) {
    "use strict";

    var oDateFormatter = DateFormat.getDateInstance({ pattern: "MM/dd/yyyy" });

    // Module-level variable to store state across handler calls
    var _oMassActionDialog = null;
    var _aMassActionContexts = [];
    var _oPageRef = null;
    var _oMassActionModel = null;

    function getPostingKey(oHandlerContext) {
        var oStateModel = PostingBidTable.ensureStateModel(oHandlerContext);
        return oStateModel && oStateModel.getProperty("/postingKey") || "";
    }

    function createBidNavigationQuery(sBidID, sPostingID) {
        var oQuery = { BidID: sBidID };
        if (sPostingID) {
            oQuery.PostingID = sPostingID;
        }
        return oQuery;
    }

    function resolveBidContext(oEvent) {
        if (!oEvent) {
            return null;
        }
        if (typeof oEvent.getPath === "function" && typeof oEvent.getProperty === "function") {
            return oEvent;
        }
        if (typeof oEvent.getParameter === "function") {
            var aContexts = oEvent.getParameter("contexts") ||
                oEvent.getParameter("selectedContexts") || [];
            if (Array.isArray(aContexts) && aContexts.length) {
                return aContexts[0];
            }
            var oContext = oEvent.getParameter("bindingContext") ||
                oEvent.getParameter("context") ||
                oEvent.getParameter("rowBindingContext");
            if (oContext) {
                return oContext;
            }
            var oItem = oEvent.getParameter("listItem") ||
                oEvent.getParameter("item") ||
                oEvent.getParameter("selectedItem");
            if (oItem && typeof oItem.getBindingContext === "function") {
                return oItem.getBindingContext();
            }
        }
        var oSource = oEvent.getSource && oEvent.getSource();
        if (oSource && typeof oSource.getBindingContext === "function") {
            var oSourceContext = oSource.getBindingContext();
            if (oSourceContext) {
                return oSourceContext;
            }
        }
        var oParent = oSource && oSource.getParent && oSource.getParent();
        while (oParent) {
            if (typeof oParent.getBindingContext === "function") {
                var oParentContext = oParent.getBindingContext();
                if (oParentContext) {
                    return oParentContext;
                }
            }
            oParent = oParent.getParent && oParent.getParent();
        }
        return null;
    }

    function navigateToBidDetails(oHandlerContext, oEvent) {
        var oContext = resolveBidContext(oEvent);
        if (!oContext) {
            return;
        }
        var sBidID = oContext.getProperty("ID");
        var oRequisitionContext = oHandlerContext.getBindingContext &&
            oHandlerContext.getBindingContext();
        var sRequisitionId = oRequisitionContext && oRequisitionContext.getProperty("ID");
        if (!sBidID || !sRequisitionId) {
            MessageBox.error("The selected Bid or Requisition could not be resolved.");
            return;
        }

        var sPostingID = getPostingKey(oHandlerContext);
        oHandlerContext.getRouting().navigateToRoute("BidDetailCustomPage", {
            RequisitionsKey: sRequisitionId,
            query: createBidNavigationQuery(sBidID, sPostingID)
        });
    }

    return {

        formatDate: function (sValue) {
            if (!sValue) return "";
            var oDate = new Date(sValue);
            return isNaN(oDate.getTime()) ? sValue : oDateFormatter.format(oDate);
        },

        // Apply the selected Posting as an application filter before every
        // table rebind. This keeps the Fiori elements table capabilities
        // (personalization, full screen and selection actions) intact.
        onBeforeRebindBidTable: function (oEvent) {
            var oTable = oEvent.getSource();
            var oStateModel = PostingBidTable.ensureStateModel(oTable);
            var sPostingKey = oStateModel.getProperty("/postingKey") || "";
            var oCollectionBindingInfo = oEvent.getParameter("collectionBindingInfo");
            var oPostingFilter = PostingBidTable.createPostingFilter(sPostingKey);

            if (!oCollectionBindingInfo) {
                return;
            }

            if (typeof oCollectionBindingInfo.addFilter === "function") {
                oCollectionBindingInfo.addFilter(oPostingFilter);
            } else {
                oCollectionBindingInfo.filters = oCollectionBindingInfo.filters || [];
                oCollectionBindingInfo.filters.push(oPostingFilter);
            }

            // Respect user personalization. Only apply the persisted business
            // sequence when the table has no explicit user-selected sort.
            var vExistingSorters = oCollectionBindingInfo.sorters || oCollectionBindingInfo.sorter;
            var bHasExplicitSort = Array.isArray(vExistingSorters)
                ? vExistingSorters.length > 0
                : Boolean(vExistingSorters);
            if (!bHasExplicitSort) {
                var aDefaultSorters = [
                    new Sorter("bidSequence", false),
                    new Sorter("bidPriority", false),
                    new Sorter("tieBreakCode", false),
                    new Sorter("submissionDateTime", false),
                    new Sorter("bidEventId", false)
                ];
                if (typeof oCollectionBindingInfo.addSorter === "function") {
                    aDefaultSorters.forEach(oCollectionBindingInfo.addSorter.bind(oCollectionBindingInfo));
                } else {
                    oCollectionBindingInfo.sorters = aDefaultSorters;
                }
            }
        },

        // ─────────────────────────────────────────────────────────────────
        // Refresh — applies current posting filter and refreshes data
        // ─────────────────────────────────────────────────────────────────
        onRefreshBidList: function (oEvent) {
            var oTable = this._view.byId("htr.e0006.bidconnect.requisitionsearch::RequisitionsObjectPage--fe::CustomSubSection::BidLists--BidListTable");
            if (!oTable) return;

            var sPostingKey = this.editFlow.getAppComponent().getModel("postingBids").getProperty("/postingKey") || "";
            var EMPTY_UUID = "00000000-0000-0000-0000-000000000000";
            var oFilter = new sap.ui.model.Filter({
                filters: [
                    new sap.ui.model.Filter("posting_ID", sap.ui.model.FilterOperator.EQ, sPostingKey || EMPTY_UUID),
                    new sap.ui.model.Filter("isDeleted", sap.ui.model.FilterOperator.EQ, false)
                ],
                and: true
            });

            // Rebind the Fiori macro table so beforeRebind applies the current
            // selected Posting. This also clears any stale application filter left
            // on the inner binding by a previous Posting selection.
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

        // ─────────────────────────────────────────────────────────────────
        // Row press — navigate to BidDetail
        // ─────────────────────────────────────────────────────────────────
        onPressRowBidTable: function (oEvent) {
            navigateToBidDetails(this, oEvent);
        },

        // ─────────────────────────────────────────────────────────────────
        // "Details" button — navigate to BidDetail
        // ─────────────────────────────────────────────────────────────────
        onPressBidDetail: function (oEvent) {
            navigateToBidDetails(this, oEvent);
        },

        // ─────────────────────────────────────────────────────────────────
        // "Mass Action" button — open popup with Action/Reason/Notes
        // ─────────────────────────────────────────────────────────────────
        onPressMassAction: async function (oEvent) {
            _aMassActionContexts = oEvent.getParameter("contexts") || [];
            if (_aMassActionContexts.length === 0) {
                MessageToast.show("Please select at least one bid.");
                return;
            }
            _oPageRef = this;
            var oView = this._view || this.getView();

            if (!_oMassActionDialog) {
                _oMassActionDialog = await Fragment.load({
                    id: "massAction",
                    name: "htr.e0006.bidconnect.requisitionsearch.ext.fragment.MassActionDialog"
                });
                _oMassActionDialog.setModel(oView.getModel());
                _oMassActionModel = new JSONModel(_emptyMassActionData());
                _oMassActionDialog.setModel(_oMassActionModel, "massAction");
                Fragment.byId("massAction", "idMassActionConfirm").attachPress(_onConfirmMassAction);
                Fragment.byId("massAction", "idMassActionCancel").attachPress(_onCancelMassAction);
                Fragment.byId("massAction", "idMassActionSelect").attachChange(_onMassActionChange);
                Fragment.byId("massAction", "idMassReasonSelect").attachChange(_onMassReasonChange);
                oView.addDependent(_oMassActionDialog);
            }

            _oMassActionDialog.setBusy(true);
            try {
                var aCommonPairs = await _loadCommonOptions(_aMassActionContexts);
                var aActions = _buildActionList(aCommonPairs);
                _oMassActionModel.setData(Object.assign(_emptyMassActionData(), {
                    availablePairs: aCommonPairs,
                    availableActions: aActions
                }));
                if (!aActions.length) {
                    MessageBox.information("The selected Bids do not share a common next Action and Reason.");
                    return;
                }
                // sap.m.Select visually shows its first item even before a change event fires.
                // Initialize the model to the same first Action so its Reasons (including
                // Bypass reasons) are visible immediately and never appear blank.
                _populateMassReasons(String(aActions[0].actionId));
                _oMassActionDialog.open();
            } catch (oError) {
                MessageBox.error("The available Bid Actions could not be loaded: " + oError.message);
            } finally {
                _oMassActionDialog.setBusy(false);
            }
        }
    };

    // ─────────────────────────────────────────────────────────────────────────
    // Private helper functions (not exposed on the handler object)
    // ─────────────────────────────────────────────────────────────────────────

    function _emptyMassActionData() {
        return {
            actionId: "",
            reasonId: "",
            notes: "",
            notesRequired: false,
            availablePairs: [],
            availableActions: [],
            availableReasons: []
        };
    }

    function _actionResultArray(oResult) {
        if (Array.isArray(oResult)) return oResult;
        if (oResult && Array.isArray(oResult.value)) return oResult.value;
        return [];
    }

    async function _loadOptionsForBid(oContext) {
        var oOperation = oContext.getModel().bindContext("/getAvailableBidActionOptions(...)");
        oOperation.setParameter("bidId", oContext.getProperty("ID"));
        await oOperation.execute();
        return _actionResultArray(oOperation.getBoundContext().getObject());
    }

    async function _loadCommonOptions(aContexts) {
        var aOptionSets = await Promise.all(aContexts.map(_loadOptionsForBid));
        if (!aOptionSets.length) return [];
        var mCommon = new Map(aOptionSets[0].map(function(oPair) {
            return [String(oPair.actionId) + "|" + String(oPair.reasonId), oPair];
        }));
        aOptionSets.slice(1).forEach(function(aPairs) {
            var oKeys = new Set(aPairs.map(function(oPair) {
                return String(oPair.actionId) + "|" + String(oPair.reasonId);
            }));
            Array.from(mCommon.keys()).forEach(function(sKey) {
                if (!oKeys.has(sKey)) mCommon.delete(sKey);
            });
        });
        return Array.from(mCommon.values()).sort(function(a, b) {
            return Number(a.actionType || 0) - Number(b.actionType || 0) ||
                Number(a.reasonDisplayOrder != null ? a.reasonDisplayOrder : (a.displayOrder || 0)) -
                    Number(b.reasonDisplayOrder != null ? b.reasonDisplayOrder : (b.displayOrder || 0)) ||
                String(a.reasonCode || "").localeCompare(String(b.reasonCode || ""));
        });
    }

    function _buildActionList(aPairs) {
        var mActions = {};
        aPairs.forEach(function(oPair) {
            // Reprioritize requires a Bid-specific override value and confirmation,
            // so it is intentionally available only from Bidder Details.
            if (Number(oPair.actionType) === 1) return;
            var sId = String(oPair.actionId);
            var iActionOrder = Number(oPair.actionDisplayOrder != null ? oPair.actionDisplayOrder : (oPair.displayOrder || 0));
            if (!mActions[sId] || iActionOrder < Number(mActions[sId].displayOrder)) {
                mActions[sId] = {
                    actionId: sId,
                    actionType: oPair.actionType,
                    displayText: oPair.actionType + " - " + oPair.actionDescription,
                    displayOrder: iActionOrder
                };
            }
        });
        return Object.keys(mActions).map(function(sKey) { return mActions[sKey]; })
            .sort(function(a, b) {
                return Number(a.actionType) - Number(b.actionType) ||
                    String(a.displayText || "").localeCompare(String(b.displayText || ""));
            });
    }

    function _populateMassReasons(sActionId) {
        var aPairs = _oMassActionModel.getProperty("/availablePairs") || [];
        var aReasons = aPairs.filter(function(oPair) {
            return String(oPair.actionId) === String(sActionId);
        }).map(function(oPair) {
            return {
                reasonId: String(oPair.reasonId),
                displayText: oPair.reasonCode + " - " + oPair.reasonDescription,
                displayOrder: Number(oPair.reasonDisplayOrder != null ? oPair.reasonDisplayOrder : (oPair.displayOrder || 0)),
                commentRequired: Boolean(oPair.commentRequired)
            };
        }).sort(function(a, b) { return a.displayOrder - b.displayOrder; });
        var oOnlyReason = aReasons.length === 1 ? aReasons[0] : null;
        _oMassActionModel.setProperty("/actionId", sActionId || "");
        _oMassActionModel.setProperty("/reasonId", oOnlyReason ? oOnlyReason.reasonId : "");
        _oMassActionModel.setProperty("/notesRequired", Boolean(oOnlyReason && oOnlyReason.commentRequired));
        _oMassActionModel.setProperty("/availableReasons", aReasons);
    }

    function _onMassActionChange(oEvent) {
        _populateMassReasons(oEvent.getSource().getSelectedKey());
    }

    function _onMassReasonChange(oEvent) {
        var sReasonId = oEvent.getSource().getSelectedKey();
        var aReasons = _oMassActionModel.getProperty("/availableReasons") || [];
        var oReason = aReasons.find(function(oItem) { return oItem.reasonId === sReasonId; });
        _oMassActionModel.setProperty("/reasonId", sReasonId || "");
        _oMassActionModel.setProperty("/notesRequired", Boolean(oReason && oReason.commentRequired));
    }

    function _onConfirmMassAction() {
        var sActionId = _oMassActionModel.getProperty("/actionId");
        var sReasonId = _oMassActionModel.getProperty("/reasonId");
        var sNotes = _oMassActionModel.getProperty("/notes") || "";
        if (!sActionId) {
            MessageBox.error("Please select an Action.");
            return;
        }
        if (!sReasonId) {
            MessageBox.error("Please select a Reason.");
            return;
        }
        if (_oMassActionModel.getProperty("/notesRequired") && !sNotes.trim()) {
            MessageBox.error("Notes are required for the selected Reason.");
            return;
        }

        var aContexts = _aMassActionContexts;
        var oModel = _oMassActionDialog.getModel();
        var iSuccess = 0;
        var iFailure = 0;
        var aFailures = [];
        _oMassActionDialog.close();
        var aPromises = aContexts.map(function(oContext) {
            var oOperation = oModel.bindContext(
                "htr.e0006.bidconnect.cjbt.CjbtService.submitAction(...)", oContext
            );
            oOperation.setParameter("actionId", Number(sActionId));
            oOperation.setParameter("reasonId", Number(sReasonId));
            oOperation.setParameter("notes", sNotes);
            return oOperation.execute().then(function() { iSuccess++; }).catch(function(oError) {
                iFailure++;
                var sBid = String(oContext.getProperty("bidEventId") || oContext.getObject().ID || "Bid");
                var sMessage = String(oError && oError.message || "Action failed");
                aFailures.push(sBid + ": " + sMessage);
                console.error("[MassAction] Failed for bid:", oContext.getObject().ID, oError);
            });
        });
        Promise.all(aPromises).then(function() {
            _oMassActionModel.setData(_emptyMassActionData());
            if (iFailure === 0) {
                MessageToast.show("Action applied to " + iSuccess + " bid(s) successfully.");
            } else {
                var sFailureDetail = aFailures.length ? "\n\n" + aFailures.slice(0, 5).join("\n") : "";
                if (aFailures.length > 5) sFailureDetail += "\n...and " + (aFailures.length - 5) + " more.";
                MessageBox.warning(iSuccess + " bid(s) updated successfully.\n" + iFailure + " bid(s) failed." + sFailureDetail);
            }
            // Refresh the Bid List binding itself after Mass Action. Refreshing
            // only the parent Requisition context does not invalidate the nested
            // BidSubmissions collection, so updated Disposition values can remain
            // stale until the entire application is reloaded.
            if (_oPageRef && typeof _oPageRef.onRefreshBidList === "function") {
                try {
                    _oPageRef.onRefreshBidList();
                } catch (oRefreshError) {
                    console.warn("[MassAction] Unable to refresh Bid List binding:", oRefreshError);
                }
            }
            if (_oPageRef && _oPageRef.getBindingContext) {
                var oBindingContext = _oPageRef.getBindingContext();
                if (oBindingContext && typeof oBindingContext.refresh === "function") oBindingContext.refresh();
            }
            if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
                window.dispatchEvent(new CustomEvent("bidconnect:requisition-data-changed", {
                    detail: { source: "mass-bid-action" }
                }));
            }
        });
    }

    function _onCancelMassAction() {
        if (_oMassActionDialog) _oMassActionDialog.close();
    }
});
