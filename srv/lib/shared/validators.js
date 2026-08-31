'use strict';

const { MAX_ADDITIONAL_LOCATIONS, parseDateOnlyUtc, trimText } = require('./utils');

/**
 * Throws 400 if location count exceeds the maximum.
 */
function validateLocationCount(locationCodes) {
  if (locationCodes.length > MAX_ADDITIONAL_LOCATIONS) {
    const error = new Error(`A maximum of ${MAX_ADDITIONAL_LOCATIONS} Additional Locations can be selected.`);
    error.statusCode = 400;
    throw error;
  }
}

/**
 * Returns the minimum end date (start + 7 days) as YYYY-MM-DD.
 */
function minimumPostingEndDate(startDate) {
  const date = parseDateOnlyUtc(startDate);
  if (!date) return null;
  date.setUTCDate(date.getUTCDate() + 7);
  return date.toISOString().slice(0, 10);
}

/**
 * Validates that posting end date is at least 7 days after start date.
 * Returns { valid, minimumEndDate }.
 */
function validatePostingDateRange(startDate, endDate) {
  const minEnd = minimumPostingEndDate(startDate);
  return minEnd && String(endDate) >= minEnd
    ? { valid: true, minimumEndDate: minEnd }
    : { valid: false, minimumEndDate: minEnd };
}

/**
 * Validates and normalizes a Bid Code value against the remote BidCodes entity.
 * Returns the normalized string code or null if empty.
 * Throws 400 if invalid.
 */
async function normalizeValidBidCode(db, value) {
  const normalized = trimText(value);
  if (!normalized) return null;
  if (!/^\d+$/.test(normalized)) {
    const error = new Error('Select a Bid Code from the configured Bid Code table.');
    error.statusCode = 400;
    throw error;
  }
  const numericId = Number(normalized);
  const rows = await db.read(db.entities.BidCodes)
    .columns('BidCodeId')
    .where({ BidCodeId: numericId })
    .limit(1);
  if (!rows || !rows[0]) {
    const error = new Error(`Bid Code ${normalized} is not configured.`);
    error.statusCode = 400;
    throw error;
  }
  return String(numericId);
}

module.exports = {
  validateLocationCount,
  minimumPostingEndDate,
  validatePostingDateRange,
  normalizeValidBidCode
};
