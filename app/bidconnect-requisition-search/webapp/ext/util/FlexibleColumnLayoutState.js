sap.ui.define([
    "sap/ui/model/json/JSONModel",
    "sap/f/library"
], function (JSONModel, fLibrary) {
    "use strict";

    var LayoutType = fLibrary.LayoutType;
    var MODEL_NAME = "fclState";
    var NORMAL_LAYOUT = LayoutType.TwoColumnsMidExpanded;
    var FULL_SCREEN_LAYOUT = LayoutType.MidColumnFullScreen;
    var mControllerState = new WeakMap();

    function getState(oController) {
        var oState = mControllerState.get(oController);
        if (!oState) {
            oState = {
                fcl: null,
                stateChangeHandler: null
            };
            mControllerState.set(oController, oState);
        }
        return oState;
    }

    function getStateModel(oController) {
        var oView = oController.getView();
        var oModel = oView.getModel(MODEL_NAME);
        if (!oModel) {
            oModel = new JSONModel({
                layout: NORMAL_LAYOUT,
                isFullScreen: false,
                icon: "sap-icon://full-screen",
                tooltip: "Enter Full Screen"
            });
            oView.setModel(oModel, MODEL_NAME);
        }
        return oModel;
    }

    function updateModel(oController, sLayout) {
        var bFullScreen = sLayout === FULL_SCREEN_LAYOUT;
        getStateModel(oController).setData({
            layout: sLayout || NORMAL_LAYOUT,
            isFullScreen: bFullScreen,
            icon: bFullScreen ? "sap-icon://exit-full-screen" : "sap-icon://full-screen",
            tooltip: bFullScreen ? "Exit Full Screen" : "Enter Full Screen"
        });
    }

    function getAppComponent(oController) {
        var oOwnerComponent = oController.getOwnerComponent && oController.getOwnerComponent();
        if (oOwnerComponent && typeof oOwnerComponent.getAppComponent === "function") {
            return oOwnerComponent.getAppComponent();
        }
        if (typeof oController.getAppComponent === "function") {
            return oController.getAppComponent();
        }
        return oOwnerComponent;
    }

    function isFlexibleColumnLayout(oControl) {
        return Boolean(
            oControl &&
            typeof oControl.isA === "function" &&
            oControl.isA("sap.f.FlexibleColumnLayout")
        );
    }

    function resolveFlexibleColumnLayout(oController) {
        var oState = getState(oController);
        if (isFlexibleColumnLayout(oState.fcl)) {
            return oState.fcl;
        }

        var oAppComponent = getAppComponent(oController);
        var oRootControl = oAppComponent && oAppComponent.getRootControl && oAppComponent.getRootControl();
        var oFcl = null;

        if (isFlexibleColumnLayout(oRootControl)) {
            oFcl = oRootControl;
        } else if (oRootControl && typeof oRootControl.byId === "function") {
            // "app" is the stable ID of the FlexibleColumnLayout inside the
            // SAP Fiori elements RootContainer FCL view.
            oFcl = oRootControl.byId("app");
        }

        if (!isFlexibleColumnLayout(oFcl) && oRootControl && typeof oRootControl.getContent === "function") {
            oFcl = oRootControl.getContent().find(isFlexibleColumnLayout) || null;
        }

        if (!isFlexibleColumnLayout(oFcl)) {
            return null;
        }

        oState.fcl = oFcl;
        oState.stateChangeHandler = function (oEvent) {
            updateModel(
                oController,
                oEvent.getParameter("layout") || oFcl.getLayout()
            );
        };
        oFcl.attachStateChange(oState.stateChangeHandler);
        return oFcl;
    }

    function setLayout(oController, sLayout) {
        var oFcl = resolveFlexibleColumnLayout(oController);
        if (!oFcl) {
            return false;
        }
        if (oFcl.getLayout() !== sLayout) {
            oFcl.setLayout(sLayout);
        }
        updateModel(oController, sLayout);
        return true;
    }

    return {
        initialize: function (oController) {
            getStateModel(oController);
            this.sync(oController);
        },

        sync: function (oController) {
            var oFcl = resolveFlexibleColumnLayout(oController);
            updateModel(oController, oFcl ? oFcl.getLayout() : NORMAL_LAYOUT);
        },

        showTwoColumns: function (oController) {
            return setLayout(oController, NORMAL_LAYOUT);
        },

        toggleMidColumnFullScreen: function (oController) {
            var oFcl = resolveFlexibleColumnLayout(oController);
            if (!oFcl) {
                return false;
            }
            return setLayout(
                oController,
                oFcl.getLayout() === FULL_SCREEN_LAYOUT ? NORMAL_LAYOUT : FULL_SCREEN_LAYOUT
            );
        },

        destroy: function (oController) {
            var oState = mControllerState.get(oController);
            if (oState && oState.fcl && oState.stateChangeHandler) {
                oState.fcl.detachStateChange(oState.stateChangeHandler);
            }
            mControllerState.delete(oController);
        }
    };
});
