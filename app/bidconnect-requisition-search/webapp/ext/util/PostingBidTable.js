sap.ui.define([
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator"
], function (JSONModel, Filter, FilterOperator) {
    "use strict";

    var EMPTY_UUID = "00000000-0000-0000-0000-000000000000";
    var _oSharedStateModel = null;

    function createInitialState() {
        return {
            requisitionKey: "",
            postingKey: "",
            postingId: "",
            postingStatus: "",
            version: 0
        };
    }

    function getAppComponent(oHost) {
        if (!oHost) return null;
        if (typeof oHost.getAppComponent === "function") return oHost.getAppComponent();
        if (oHost.base && typeof oHost.base.getAppComponent === "function") return oHost.base.getAppComponent();
        if (typeof oHost.getOwnerComponent === "function") {
            var oOwner = oHost.getOwnerComponent();
            return oOwner && typeof oOwner.getAppComponent === "function" ? oOwner.getAppComponent() : oOwner;
        }
        return null;
    }

    function ensureStateModel(oHost) {
        if (!_oSharedStateModel) {
            _oSharedStateModel = new JSONModel(createInitialState());
        }

        // Attach to component so all views/fragments see it
        var oApp = getAppComponent(oHost);
        if (oApp && oApp.getModel && oApp.getModel("postingBids") !== _oSharedStateModel) {
            oApp.setModel(_oSharedStateModel, "postingBids");
        }
        return _oSharedStateModel;
    }

    function setState(oHost, mState) {
        var oModel = ensureStateModel(oHost);
        var iVersion = Number(oModel.getProperty("/version") || 0) + 1;
        oModel.setData(Object.assign(createInitialState(), mState || {}, { version: iVersion }));
        return iVersion;
    }

    /**
     * Creates the posting filter used by onBeforeRebindBidTable.
     */
    function createPostingFilter(sPostingKey) {
        var sKey = String(sPostingKey || "").trim();
        return new Filter({
            filters: [
                new Filter("posting_ID", FilterOperator.EQ, sKey || EMPTY_UUID),
                new Filter("isDeleted", FilterOperator.EQ, false)
            ],
            and: true
        });
    }

    /**
     * Finds a control by suffix ID within the view.
     */
    function findControlBySuffix(oView, sSuffix) {
        if (!oView || !sSuffix) return null;
        var oControl = typeof oView.byId === "function" ? oView.byId(sSuffix) : null;
        if (oControl) return oControl;

        // Fallback: search aggregated objects for custom section sub-views
        if (typeof oView.findAggregatedObjects === "function") {
            var aMatches = oView.findAggregatedObjects(true, function (oEl) {
                var sId = oEl.getId && oEl.getId();
                return sId && sId.endsWith("--" + sSuffix);
            });
            if (aMatches && aMatches.length > 0) return aMatches[0];
        }
        return null;
    }

    function findContainingView(oControl) {
        var oCurrent = oControl;
        while (oCurrent) {
            if (oCurrent.isA && oCurrent.isA("sap.ui.core.mvc.View")) return oCurrent;
            oCurrent = typeof oCurrent.getParent === "function" ? oCurrent.getParent() : null;
        }
        return null;
    }

    function normalizePostingKey(sKey) {
        return decodeURIComponent(String(sKey || "")).replace(/^'+|'+$/g, "").trim();
    }

    return {
        EMPTY_UUID: EMPTY_UUID,
        ensureStateModel: ensureStateModel,
        setState: setState,
        createPostingFilter: createPostingFilter,
        findControlBySuffix: findControlBySuffix,
        findContainingView: findContainingView,
        normalizePostingKey: normalizePostingKey
    };
});
