'use strict';

const cds = require('@sap/cds');

const SERVICE_NAME = 'htr.e0006.bidconnect.service.BidConnectDataService';

/**
 * Returns the remote BidConnectDataService connection.
 * cds.connect.to() is idempotent — it returns the same instance on repeated calls.
 */
async function getDb() {
  return cds.connect.to(SERVICE_NAME);
}

module.exports = { getDb };
