sap.ui.define([], function () {
    "use strict";

    async function validate(oModel, aRequisitionIds) {
        var aIds = (Array.isArray(aRequisitionIds) ? aRequisitionIds : [aRequisitionIds])
            .map(function (sId) { return String(sId || "").trim(); })
            .filter(function (sId, iIndex, aValues) {
                return sId && aValues.indexOf(sId) === iIndex;
            });

        if (!oModel || aIds.length === 0) {
            return {
                success: false,
                message: "Select at least one Requisition."
            };
        }

        var oOperation = oModel.bindContext("/validatePostingSelection(...)");
        try {
            oOperation.setParameter("requisitionId", aIds[0]);
            oOperation.setParameter("requisitionIdsCsv", aIds.join(","));
            await oOperation.execute();
            return oOperation.getBoundContext().getObject();
        } finally {
            if (typeof oOperation.destroy === "function") {
                oOperation.destroy();
            }
        }
    }

    return {
        validate: validate
    };
});
