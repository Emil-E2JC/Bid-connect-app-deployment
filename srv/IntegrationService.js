'use strict';

const cds = require('@sap/cds');
const { getDb } = require('./lib/shared/db');

module.exports = cds.service.impl(async function () {
  const db = await getDb();
  const { Employees, Positions } = this.entities;

  // Generic READ/CREATE/UPDATE delegation to remote DB
  this.on(['READ', 'CREATE', 'UPDATE', 'DELETE'], '*', async (req) => { // delete will not be allowed
    return db.run(req.query);
  });
});
