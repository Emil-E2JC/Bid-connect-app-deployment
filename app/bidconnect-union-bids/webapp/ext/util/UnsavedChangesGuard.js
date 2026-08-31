sap.ui.define([
    "sap/m/MessageBox",
    "sap/ui/core/routing/HashChanger"
], function (MessageBox, HashChanger) {
    "use strict";

    // Shared across the three BidConnect UI modules when they run in the same shell.
    // V3 replaces the UI-037 post-navigation FCL restoration approach with a
    // true pre-navigation decision that does not mutate the current page first.
    var GLOBAL_KEY = "__bidConnectUnsavedChangesGuardV3";
    if (window[GLOBAL_KEY]) {
        return window[GLOBAL_KEY];
    }

    var LEAVE_ACTION = "Leave Page";
    var STAY_ACTION = "Stay on Page";
    var oState = {
        ownerCount: 0,
        initialized: false,
        active: false,
        scope: "",
        label: "work",
        promptOpen: false,
        promptToken: null,
        bypassCount: 0,
        hashChanger: null,
        originalSetHash: null,
        originalReplaceHash: null,
        beforeUnloadHandler: null,
        activationSequence: 0
    };

    function currentHash() {
        if (oState.hashChanger && typeof oState.hashChanger.getHash === "function") {
            return oState.hashChanger.getHash() || "";
        }
        return window.location.hash.replace(/^#/, "");
    }

    function cancelPendingPrompt() {
        if (oState.promptToken) {
            oState.promptToken.cancelled = true;
        }
        oState.promptToken = null;
        oState.promptOpen = false;
    }

    function runBypassed(fnCallback) {
        oState.bypassCount += 1;
        try {
            return fnCallback && fnCallback();
        } finally {
            window.setTimeout(function () {
                oState.bypassCount = Math.max(0, oState.bypassCount - 1);
            }, 0);
        }
    }

    function invokeCallback(fnCallback) {
        try {
            var vResult = fnCallback && fnCallback();
            if (vResult && typeof vResult.catch === "function") {
                vResult.catch(function (oError) {
                    console.error("[UnsavedChangesGuard] Confirmed navigation failed:", oError);
                });
            }
        } catch (oError) {
            console.error("[UnsavedChangesGuard] Confirmed navigation failed:", oError);
        }
    }

    function deactivate(sScope) {
        if (sScope && oState.scope && sScope !== oState.scope) {
            return false;
        }

        oState.active = false;
        oState.scope = "";
        oState.label = "work";
        oState.activationSequence += 1;
        cancelPendingPrompt();
        return true;
    }

    function requestLeaveDecision() {
        if (!oState.active) {
            return Promise.resolve(true);
        }

        // A modal prompt already owns the original navigation attempt. Any
        // repeated row press/close event while it is open must be rejected so
        // it cannot create a second or phantom navigation after the dialog.
        if (oState.promptOpen) {
            return Promise.resolve(false);
        }

        var oToken = {
            cancelled: false,
            activationSequence: oState.activationSequence
        };
        oState.promptOpen = true;
        oState.promptToken = oToken;

        return new Promise(function (resolve) {
            MessageBox.warning(
                "You have an in-progress " + oState.label +
                " operation. Leaving this page will discard any unsaved changes. " +
                "Choose Leave Page to continue, or Stay on Page to complete the operation.",
                {
                    title: "Leave In-Progress Work?",
                    actions: [LEAVE_ACTION, STAY_ACTION],
                    emphasizedAction: STAY_ACTION,
                    initialFocus: STAY_ACTION,
                    onClose: function (sAction) {
                        var bCurrentPrompt = oState.promptToken === oToken;
                        if (bCurrentPrompt) {
                            oState.promptToken = null;
                            oState.promptOpen = false;
                        }

                        // If the operation was completed, cancelled, or replaced
                        // while the prompt was open, never execute its old route.
                        if (
                            oToken.cancelled ||
                            oToken.activationSequence !== oState.activationSequence
                        ) {
                            resolve(false);
                            return;
                        }

                        resolve(sAction === LEAVE_ACTION);
                    }
                }
            );
        });
    }

    /**
     * Hook for sap.fe routing.onBeforeNavigation.
     * Return true to stop the standard navigation; false to let it continue.
     */
    function beforeNavigation() {
        if (!oState.active || oState.bypassCount > 0) {
            return Promise.resolve(false);
        }

        if (oState.promptOpen) {
            return Promise.resolve(true);
        }

        return requestLeaveDecision().then(function (bLeave) {
            if (!bLeave) {
                return true;
            }

            // Deactivate before returning false. The standard Fiori elements
            // navigation can then update the hash/layout exactly once.
            deactivate();
            return false;
        });
    }

    function confirmLeave(fnOnLeave) {
        if (!oState.active) {
            invokeCallback(fnOnLeave);
            return Promise.resolve(true);
        }

        if (oState.promptOpen) {
            return Promise.resolve(false);
        }

        return requestLeaveDecision().then(function (bLeave) {
            if (!bLeave) {
                return false;
            }

            deactivate();
            runBypassed(function () {
                invokeCallback(fnOnLeave);
            });
            return true;
        });
    }

    function guardHashMethod(sMethodName, sHash) {
        var fnOriginal = sMethodName === "replaceHash"
            ? oState.originalReplaceHash
            : oState.originalSetHash;
        var sTargetHash = String(sHash || "");

        if (
            !oState.active ||
            oState.bypassCount > 0 ||
            sTargetHash === currentHash()
        ) {
            return fnOriginal.call(oState.hashChanger, sTargetHash);
        }

        confirmLeave(function () {
            fnOriginal.call(oState.hashChanger, sTargetHash);
        });
        return undefined;
    }

    function onBeforeUnload(oEvent) {
        if (!oState.active) {
            return undefined;
        }
        oEvent.preventDefault();
        oEvent.returnValue = "";
        return "";
    }

    function ensureInitialized() {
        if (oState.initialized) {
            return;
        }

        oState.hashChanger = HashChanger.getInstance();
        oState.originalSetHash = oState.hashChanger.setHash;
        oState.originalReplaceHash = oState.hashChanger.replaceHash;

        oState.hashChanger.setHash = function (sHash) {
            return guardHashMethod("setHash", sHash);
        };
        oState.hashChanger.replaceHash = function (sHash) {
            return guardHashMethod("replaceHash", sHash);
        };

        oState.beforeUnloadHandler = onBeforeUnload;
        window.addEventListener("beforeunload", oState.beforeUnloadHandler);
        oState.initialized = true;
    }

    function initialize() {
        oState.ownerCount += 1;
        ensureInitialized();
    }

    function destroy() {
        oState.ownerCount = Math.max(0, oState.ownerCount - 1);
        if (!oState.initialized || oState.ownerCount > 0) {
            return;
        }

        window.removeEventListener("beforeunload", oState.beforeUnloadHandler);

        if (oState.hashChanger) {
            oState.hashChanger.setHash = oState.originalSetHash;
            oState.hashChanger.replaceHash = oState.originalReplaceHash;
        }

        cancelPendingPrompt();
        oState.initialized = false;
        oState.active = false;
        oState.scope = "";
        oState.label = "work";
        oState.bypassCount = 0;
        oState.hashChanger = null;
        oState.originalSetHash = null;
        oState.originalReplaceHash = null;
        oState.beforeUnloadHandler = null;
        oState.activationSequence += 1;
    }

    var oApi = {
        initialize: initialize,
        destroy: destroy,
        activate: function (sScope, sLabel) {
            ensureInitialized();
            cancelPendingPrompt();
            oState.activationSequence += 1;
            oState.active = true;
            oState.scope = sScope || "in-progress-work";
            oState.label = sLabel || "work";
        },
        deactivate: deactivate,
        beforeNavigation: beforeNavigation,
        confirmLeave: confirmLeave,
        isActive: function (sScope) {
            return oState.active && (!sScope || sScope === oState.scope);
        },
        getScope: function () {
            return oState.scope;
        }
    };

    window[GLOBAL_KEY] = oApi;
    return oApi;
});
