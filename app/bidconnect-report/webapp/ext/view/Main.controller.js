sap.ui.define([
    "sap/fe/core/PageController",
    "sap/ui/core/format/DateFormat",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator"
], function (PageController, DateFormat, Filter, FilterOperator) {
    "use strict";

    var oDateFormatter = DateFormat.getDateInstance({ pattern: "MM/dd/yyyy" });

    function getTodayString() {
        var d = new Date();
        var yyyy = d.getFullYear();
        var mm = String(d.getMonth() + 1).padStart(2, '0');
        var dd = String(d.getDate()).padStart(2, '0');
        return yyyy + '-' + mm + '-' + dd;
    }

    return PageController.extend("htr.e0006.bidconnect.report.ext.view.Main", {
        formatDate: function (sValue) {
            if (!sValue) return "";
            var oDate = new Date(sValue);
            return isNaN(oDate.getTime()) ? sValue : oDateFormatter.format(oDate);
        },

        onInit: function () {
            if (PageController.prototype.onInit) {
                PageController.prototype.onInit.apply(this, arguments);
            }
        },

        onAfterRendering: function () {
            // Default the Bypass Run Date filter to today
            var oFilterBar = this.byId("idBypassFilter");
            if (oFilterBar && oFilterBar.getConditions) {
                var oConditions = oFilterBar.getConditions();
                if (!oConditions.runDate || !oConditions.runDate.length) {
                    oFilterBar.setConditions(Object.assign({}, oConditions, {
                        runDate: [{ operator: "EQ", values: [getTodayString()] }]
                    }));
                }
            }
        }
    });
});
