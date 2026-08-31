sap.ui.define([
    "sap/fe/core/PageController",
    "sap/ui/core/format/DateFormat",
    "htr/e0006/bidconnect/candidate/ext/util/UnsavedChangesGuard"
], function (PageController, DateFormat, UnsavedChangesGuard) {
    "use strict";

    var oDateFormatter = DateFormat.getDateInstance({ pattern: "MM/dd/yyyy" });

    return PageController.extend("htr.e0006.bidconnect.candidate.ext.view.Main", {

        formatDate: function (sValue) {
            if (!sValue) return "";
            var oDate = new Date(sValue);
            return isNaN(oDate.getTime()) ? sValue : oDateFormatter.format(oDate);
        },

        onInit: function () {
            if (PageController.prototype.onInit) {
                PageController.prototype.onInit.apply(this, arguments);
            }
            this._fnBidChanged = function (oEvent) {
                var oDetail = oEvent && oEvent.detail ? oEvent.detail : {};
                if (oDetail.refreshActivePostings !== false) {
                    this._refreshTable("TablePostings");
                }
                if (oDetail.refreshBidHistory === true) {
                    this._refreshTable("TableBids");
                }
            }.bind(this);
            if (typeof window !== "undefined" && window.addEventListener) {
                window.addEventListener("bidconnect:candidate-bid-changed", this._fnBidChanged);
            }
        },

        onPageReady: function () {
            var bPendingBidRefresh = false;
            if (typeof window !== "undefined" && window.sessionStorage) {
                try { bPendingBidRefresh = Boolean(window.sessionStorage.getItem("bidconnectCandidateBidRefresh")); } catch (oError) { bPendingBidRefresh = false; }
            }
            if (bPendingBidRefresh) {
                this._refreshTable("TablePostings");
                this._refreshTable("TableBids");
            }
            if (this._bInitialSearchTriggered) {
                return;
            }
            this._bInitialSearchTriggered = true;

            var oFilterBar = this.byId("mainFilterBar");
            var oTable = this.byId("TablePostings");

            // Run the same FilterBar lifecycle as Go once.  In addition, resume
            // the table binding directly because FPM can leave a macros.Table
            // binding suspended even when the FilterBar advertises initialLoad.
            // CandidateService still applies the Active Posting predicate, so the
            // first screen is the unfiltered set of currently open postings.
            try {
                if (oFilterBar) {
                    if (typeof oFilterBar.triggerSearch === "function") {
                        oFilterBar.triggerSearch();
                    } else if (typeof oFilterBar.search === "function") {
                        oFilterBar.search();
                    } else if (typeof oFilterBar.fireSearch === "function") {
                        oFilterBar.fireSearch();
                    }
                }

                var fnActivate = function () {
                    var oBinding = oTable && (oTable.getRowBinding
                        ? oTable.getRowBinding()
                        : (oTable.getBinding ? oTable.getBinding("items") : null));
                    if (!oBinding) {
                        if (oTable && typeof oTable.rebind === "function") {
                            oTable.rebind();
                        }
                        return;
                    }
                    if (typeof oBinding.isSuspended === "function" && oBinding.isSuspended() && typeof oBinding.resume === "function") {
                        oBinding.resume();
                    } else if (typeof oBinding.refresh === "function") {
                        oBinding.refresh();
                    }
                };
                fnActivate();
                setTimeout(fnActivate, 100);
            } catch (oError) {
                this._bInitialSearchTriggered = false;
                console.warn("[Union Bids] Initial Active Postings load could not be triggered:", oError);
            }
        },

        onExit: function () {
            if (typeof window !== "undefined" && window.removeEventListener && this._fnBidChanged) {
                window.removeEventListener("bidconnect:candidate-bid-changed", this._fnBidChanged);
            }
            this._fnBidChanged = null;
            if (PageController.prototype.onExit) {
                PageController.prototype.onExit.apply(this, arguments);
            }
        },

        _refreshTable: function (sTableId) {
            var fnRefresh = function () {
                var oTable = this.byId(sTableId);
                if (!oTable) return false;
                var oBinding = oTable.getRowBinding
                    ? oTable.getRowBinding()
                    : (oTable.getBinding ? oTable.getBinding("items") : null);
                if (!oBinding) {
                    if (typeof oTable.rebind === "function") oTable.rebind();
                    return false;
                }
                if (typeof oBinding.isSuspended === "function" && oBinding.isSuspended() && typeof oBinding.resume === "function") {
                    oBinding.resume();
                } else if (typeof oBinding.refresh === "function") {
                    oBinding.refresh();
                }
                return true;
            }.bind(this);

            // FCL/router transitions can briefly recreate/suspend the begin-column binding.
            // Retry through the navigation settle window so Bid History does not require a browser refresh.
            var aDelays = [0, 75, 250, 600];
            aDelays.forEach(function (iDelay, iIndex) {
                setTimeout(function () {
                    var bRefreshed = fnRefresh();
                    if (sTableId === "TableBids" && bRefreshed && iIndex === aDelays.length - 1 && typeof window !== "undefined" && window.sessionStorage) {
                        try { window.sessionStorage.removeItem("bidconnectCandidateBidRefresh"); } catch (oError) { /* best effort */ }
                    }
                }, iDelay);
            });
        },

        onRefreshActivePostings: function () {
            this._refreshTable("TablePostings");
        },

        onRefreshBidHistory: function () {
            this._refreshTable("TableBids");
        },

        onPressPostingRow: async function (oEvent) {
            var oRowContext = oEvent.getParameter("bindingContext");
            if (!oRowContext) {
                return;
            }

            var sPostingId = oRowContext.getProperty("ID");
            if (!sPostingId && typeof oRowContext.requestProperty === "function") {
                sPostingId = await oRowContext.requestProperty("ID");
            }
            if (!sPostingId) {
                return;
            }

            return this._navigateWithUnsavedChangesGuard("PostingsObjectPage", {
                PostingsKey: sPostingId
            });
        },

        onPressBidRow: async function (oEvent) {
            var oRowContext = oEvent.getParameter("bindingContext");
            if (!oRowContext) {
                return;
            }

            var sBidId = oRowContext.getProperty("ID");
            if (!sBidId && typeof oRowContext.requestProperty === "function") {
                sBidId = await oRowContext.requestProperty("ID");
            }
            if (!sBidId) {
                return;
            }

            return this._navigateWithUnsavedChangesGuard("BidsObjectPage", {
                BidsKey: sBidId
            });
        },

        _navigateWithUnsavedChangesGuard: function (sRouteName, oParameters) {
            var oRouting = this.getExtensionAPI().getRouting();
            return UnsavedChangesGuard.confirmLeave(function () {
                return oRouting.navigateToRoute(sRouteName, oParameters);
            });
        }
    });
});
