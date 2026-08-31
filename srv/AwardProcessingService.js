'use strict';

const cds = require('@sap/cds');
const { getDb } = require('./lib/shared/db');
const { processDueAwardReportDates } = require('./lib/shared/award-lifecycle');

const asBoolean = (value) => value === true || ['TRUE', '1', 'X', 'YES', 'Y']
  .includes(String(value == null ? '' : value).trim().toUpperCase());

const safeJson = (value) => {
  try {
    return JSON.stringify(value);
  } catch (error) {
    return JSON.stringify({ serializationError: error.message });
  }
};

const normalizedAsOf = (value) => {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    throw Object.assign(new Error('asOf must be a valid timestamp.'), { statusCode: 400 });
  }
  return date;
};

module.exports = cds.service.impl(async function() {
  const db = await getDb();

  this.on('processDueAwards', async (req) => {
    try {
      const asOf = normalizedAsOf(req.data.asOf);
      const simulationMode = asBoolean(req.data.simulationMode);
      const requestedMaximum = Number(req.data.maxAwards || 500);
      const maxAwards = Number.isInteger(requestedMaximum)
        ? Math.max(1, Math.min(requestedMaximum, 2000))
        : 500;
      const prefix = String(
        req.data.correlationIdPrefix || `AWARD-FILL-${asOf.toISOString()}`
      ).trim().slice(0, 80);

      const result = await processDueAwardReportDates({
        db,
        asOf,
        simulationMode,
        maxAwards,
        actor: simulationMode ? 'BIDCONNECT_AWARD_SIMULATION' : 'BIDCONNECT_AWARD_PROCESSOR',
        correlationIdPrefix: prefix
      });

      return {
        success: result.errors === 0,
        simulationMode,
        status: simulationMode
          ? (result.errors > 0 ? 'SimulatedWithErrors' : 'Simulated')
          : (result.errors > 0 ? 'CompletedWithErrors' : 'Completed'),
        message: result.message,
        awardsFound: Number(result.found || 0),
        awardsProcessed: Number(result.processed || 0),
        awardErrors: Number(result.errors || 0),
        detailsJson: safeJson(result.details || [])
      };
    } catch (error) {
      const statusCode = Number(error.statusCode || error.status || 500);
      if (statusCode >= 500) {
        console.error('[AwardProcessingService] Award Report-Date processing failure:', error);
      }
      return req.error(statusCode, error.message || 'Award Report-Date processing failed.');
    }
  });
});

module.exports._test = { asBoolean, normalizedAsOf };
