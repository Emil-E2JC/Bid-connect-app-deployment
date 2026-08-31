'use strict';

// ─── Constants ───────────────────────────────────────────────────────────────

const ACTIVE_BID_DISPOSITIONS = ['Submitted', 'InProcess', 'Hold'];

const VALID_AWARD_STATUSES = new Set([
  'Pending', 'Offered', 'Accepted', 'AwardFilled', 'Declined', 'Rescinded', 'Completed', 'Cancelled'
]);

const MAX_ADDITIONAL_LOCATIONS = 5;
const MAX_RESUME_BYTES = 1024 * 1024;
const ALLOWED_RESUME_EXTENSIONS = new Set(['pdf', 'docx']);

// ─── Text Utilities ──────────────────────────────────────────────────────────

function trimText(value) {
  return value == null ? '' : String(value).trim();
}

function uniqueValues(values) {
  return [...new Set((values || []).filter(v => v != null && v !== ''))];
}

// ─── Parsing ─────────────────────────────────────────────────────────────────

function parseLocationCodes(csv) {
  return uniqueValues(String(csv || '').split(',').map(v => v.trim()));
}

function parsePositionIds(csv) {
  return uniqueValues(String(csv || '').split(',').map(v => v.trim()));
}

function parseDateOnlyUtc(value) {
  const parts = String(value || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(p => !Number.isFinite(p))) return null;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
}

// ─── Display Formatting ──────────────────────────────────────────────────────

function formatEmployeeName(employee, fallbackId) {
  if (!employee) return fallbackId || '';
  const legal = [employee.legalFirstName, employee.legalLastName].filter(Boolean).join(' ').trim();
  return legal || employee.workEmail || fallbackId || '';
}

// ─── Collection Helpers ──────────────────────────────────────────────────────

function indexBy(rows, key) {
  return new Map((rows || []).map(row => [row[key], row]));
}

function toRows(result) {
  return Array.isArray(result) ? result : result ? [result] : [];
}

// ─── Configuration Matching (for bid action state machine) ───────────────────

function isConfigurationWildcard(value) {
  return trimText(value) === '*';
}

function matchesConfigurationValue(configuredValue, actualValue) {
  return isConfigurationWildcard(configuredValue) || trimText(configuredValue) === trimText(actualValue);
}

function transitionSpecificity(row) {
  return (isConfigurationWildcard(row && row.ActionType) ? 0 : 1) +
    (isConfigurationWildcard(row && row.ActionRsn) ? 0 : 1);
}

module.exports = {
  // Constants
  ACTIVE_BID_DISPOSITIONS,
  VALID_AWARD_STATUSES,
  MAX_ADDITIONAL_LOCATIONS,
  MAX_RESUME_BYTES,
  ALLOWED_RESUME_EXTENSIONS,

  // Text
  trimText,
  uniqueValues,

  // Parsing
  parseLocationCodes,
  parsePositionIds,
  parseDateOnlyUtc,

  // Display
  formatEmployeeName,

  // Collections
  indexBy,
  toRows,

  // Configuration matching
  isConfigurationWildcard,
  matchesConfigurationValue,
  transitionSpecificity
};
