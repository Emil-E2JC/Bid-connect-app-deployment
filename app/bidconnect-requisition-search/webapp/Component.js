sap.ui.define([
    "sap/base/i18n/Formatting",
    "sap/fe/core/AppComponent",
    "sap/ui/model/json/JSONModel",
    "htr/e0006/bidconnect/requisitionsearch/ext/util/UnsavedChangesGuard"
], function (Formatting, Component, JSONModel, UnsavedChangesGuard) {
    "use strict";

    function applyTimezoneAwareTimeFormatting() {
        var mFallbackPatterns = {
            short: "h:mm a z",
            medium: "h:mm:ss a z",
            long: "h:mm:ss a z",
            full: "h:mm:ss a z"
        };

        Object.keys(mFallbackPatterns).forEach(function (sStyle) {
            var sPattern = Formatting.getTimePattern(sStyle);
            if (!sPattern) {
                Formatting.setTimePattern(sStyle, mFallbackPatterns[sStyle]);
                return;
            }
            if (!/[zZvVOXx]/.test(sPattern)) {
                Formatting.setTimePattern(sStyle, sPattern + " z");
            }
        });
    }


    var BIDCONNECT_PASTE_SUPPORT_KEY = "__bidconnectClipboardPasteSupportV1";

    function isEditableTextTarget(oTarget) {
        if (!oTarget || oTarget.disabled || oTarget.readOnly) {
            return false;
        }
        var sTagName = String(oTarget.tagName || "").toLowerCase();
        if (sTagName === "textarea") {
            return true;
        }
        if (sTagName !== "input") {
            return false;
        }
        return ["", "text", "search", "tel", "url", "password"].indexOf(String(oTarget.type || "").toLowerCase()) !== -1;
    }

    function applyClipboardText(oTarget, sClipboardText) {
        var sText = String(sClipboardText == null ? "" : sClipboardText);
        if (String(oTarget.tagName || "").toLowerCase() === "input") {
            sText = sText.replace(/[\r\n]+/g, " ");
        }

        var sCurrent = String(oTarget.value == null ? "" : oTarget.value);
        var iStart = typeof oTarget.selectionStart === "number" ? oTarget.selectionStart : sCurrent.length;
        var iEnd = typeof oTarget.selectionEnd === "number" ? oTarget.selectionEnd : iStart;

        if (typeof oTarget.setRangeText === "function") {
            oTarget.setRangeText(sText, iStart, iEnd, "end");
        } else {
            oTarget.value = sCurrent.slice(0, iStart) + sText + sCurrent.slice(iEnd);
        }

        var oInputEvent;
        try {
            oInputEvent = new InputEvent("input", {
                bubbles: true,
                composed: true,
                inputType: "insertFromPaste",
                data: sText
            });
        } catch (oError) {
            oInputEvent = new Event("input", { bubbles: true, composed: true });
        }
        oTarget.dispatchEvent(oInputEvent);
    }

    function installClipboardPasteSupport() {
        if (typeof window === "undefined" || typeof document === "undefined") {
            return;
        }
        var oExisting = window[BIDCONNECT_PASTE_SUPPORT_KEY];
        if (oExisting) {
            oExisting.refCount += 1;
            return;
        }

        var oRecentlyHandled = typeof WeakMap === "function" ? new WeakMap() : null;
        var fnMarkHandled = function (oTarget) {
            if (oRecentlyHandled) {
                oRecentlyHandled.set(oTarget, Date.now());
            }
        };
        var fnWasRecentlyHandled = function (oTarget) {
            if (!oRecentlyHandled) {
                return false;
            }
            var iHandledAt = oRecentlyHandled.get(oTarget) || 0;
            return Date.now() - iHandledAt < 250;
        };

        var fnPaste = function (oEvent) {
            var oTarget = oEvent.target;
            if (!isEditableTextTarget(oTarget)) {
                return;
            }
            var oClipboard = oEvent.clipboardData || (typeof window !== "undefined" && window.clipboardData);
            if (!oClipboard || typeof oClipboard.getData !== "function") {
                return;
            }
            var sText = oClipboard.getData("text/plain") || oClipboard.getData("Text");
            if (typeof sText !== "string") {
                return;
            }

            // UI5 text/search inputs natively support paste. This compatibility
            // handler guarantees the native input semantics when the surrounding
            // preview/shell suppresses the browser default paste action.
            oEvent.preventDefault();
            applyClipboardText(oTarget, sText);
            fnMarkHandled(oTarget);
        };

        var fnKeyDown = function (oEvent) {
            var oTarget = oEvent.target;
            var bPasteShortcut = (oEvent.ctrlKey || oEvent.metaKey) && !oEvent.altKey && String(oEvent.key || "").toLowerCase() === "v";
            if (!bPasteShortcut || !isEditableTextTarget(oTarget)) {
                return;
            }

            // If a parent shell cancels Ctrl/Cmd+V before the browser can emit a
            // paste event, use the Clipboard API as a user-gesture fallback. A
            // successful native/captured paste is detected and never duplicated.
            window.setTimeout(function () {
                if (fnWasRecentlyHandled(oTarget) || !oEvent.defaultPrevented) {
                    return;
                }
                if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
                    return;
                }
                navigator.clipboard.readText().then(function (sText) {
                    if (!fnWasRecentlyHandled(oTarget) && typeof sText === "string") {
                        applyClipboardText(oTarget, sText);
                        fnMarkHandled(oTarget);
                    }
                }).catch(function () {
                    // Native paste remains the primary path; clipboard permission
                    // denial must not surface as an application error.
                });
            }, 0);
        };

        document.addEventListener("paste", fnPaste, true);
        document.addEventListener("keydown", fnKeyDown, true);
        window[BIDCONNECT_PASTE_SUPPORT_KEY] = {
            refCount: 1,
            pasteHandler: fnPaste,
            keyDownHandler: fnKeyDown
        };
    }

    function removeClipboardPasteSupport() {
        if (typeof window === "undefined" || typeof document === "undefined") {
            return;
        }
        var oSupport = window[BIDCONNECT_PASTE_SUPPORT_KEY];
        if (!oSupport) {
            return;
        }
        oSupport.refCount -= 1;
        if (oSupport.refCount > 0) {
            return;
        }
        document.removeEventListener("paste", oSupport.pasteHandler, true);
        document.removeEventListener("keydown", oSupport.keyDownHandler, true);
        delete window[BIDCONNECT_PASTE_SUPPORT_KEY];
    }

    return Component.extend("htr.e0006.bidconnect.requisitionsearch.Component", {
        metadata: {
            manifest: "json"
        },

        init: function () {
            applyTimezoneAwareTimeFormatting();
            UnsavedChangesGuard.initialize();
            Component.prototype.init.apply(this, arguments);
            installClipboardPasteSupport();

            this.setModel(new JSONModel({
                loading: false,
                items: [],
                suggestedBidCode: "",
                candidateCount: 0,
                returnedCount: 0,
                matchLevel: "NONE",
                message: "",
                hasCandidates: false
            }), "bidCodeEligibility");

            var oRouter = this.getRouter();
            this._mGuardRouteHandlers = {
                PostingCreateCustomPage: function () {
                    UnsavedChangesGuard.activate("posting-create", "Posting");
                },
                BidDetailCustomPage: function () {
                    UnsavedChangesGuard.activate("bid-action", "Bid");
                },
                RequisitionsMain: function () {
                    UnsavedChangesGuard.deactivate("posting-create");
                    UnsavedChangesGuard.deactivate("posting-edit");
                    UnsavedChangesGuard.deactivate("bid-action");
                },
                RequisitionsObjectPage: function () {
                    UnsavedChangesGuard.deactivate("posting-create");
                    UnsavedChangesGuard.deactivate("posting-edit");
                    UnsavedChangesGuard.deactivate("bid-action");
                },
                Requisitions_postingsObjectPage: function () {
                    UnsavedChangesGuard.deactivate("posting-create");
                    UnsavedChangesGuard.deactivate("bid-action");
                }
            };

            Object.keys(this._mGuardRouteHandlers).forEach(function (sRouteName) {
                var oRoute = oRouter.getRoute(sRouteName);
                if (oRoute) {
                    oRoute.attachPatternMatched(this._mGuardRouteHandlers[sRouteName]);
                }
            }.bind(this));
        },

        destroy: function () {
            var oRouter = this.getRouter && this.getRouter();
            if (oRouter && this._mGuardRouteHandlers) {
                Object.keys(this._mGuardRouteHandlers).forEach(function (sRouteName) {
                    var oRoute = oRouter.getRoute(sRouteName);
                    if (oRoute) {
                        oRoute.detachPatternMatched(this._mGuardRouteHandlers[sRouteName]);
                    }
                }.bind(this));
            }
            removeClipboardPasteSupport();
            UnsavedChangesGuard.destroy();
            Component.prototype.destroy.apply(this, arguments);
        }
    });
});
