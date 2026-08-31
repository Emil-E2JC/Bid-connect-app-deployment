'use strict';

/**
 * PII Masking Utility
 *
 * Masks personally identifiable information before logging.
 * Use this for any log output that may contain employee data,
 * emails, employee IDs, or other sensitive fields.
 */

/**
 * Masks an email address: "john.doe@company.com" → "j******e@c****y.com"
 */
function maskEmail(email) {
  if (!email || typeof email !== 'string') return '***';
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  const local = parts[0];
  const domain = parts[1];
  const maskedLocal = local.length <= 2
    ? '*'.repeat(local.length)
    : local[0] + '*'.repeat(local.length - 2) + local[local.length - 1];
  const domainParts = domain.split('.');
  const maskedDomain = domainParts.map((part, index) => {
    if (index === domainParts.length - 1) return part; // keep TLD
    return part.length <= 2 ? '*'.repeat(part.length) : part[0] + '*'.repeat(part.length - 2) + part[part.length - 1];
  }).join('.');
  return `${maskedLocal}@${maskedDomain}`;
}

/**
 * Masks an employee ID: "EMP012345" → "EMP***345"
 */
function maskEmployeeId(id) {
  if (!id || typeof id !== 'string') return '***';
  if (id.length <= 4) return '*'.repeat(id.length);
  return id.slice(0, 3) + '*'.repeat(id.length - 6) + id.slice(-3);
}

/**
 * Masks a UUID: "a1b2c3d4-e5f6-..." → "a1b2****-...-****f6g7"
 */
function maskUuid(uuid) {
  if (!uuid || typeof uuid !== 'string') return '***';
  if (uuid.length <= 8) return '*'.repeat(uuid.length);
  return uuid.slice(0, 4) + '****-****-****-****' + uuid.slice(-4);
}

/**
 * Masks a person name: "John Doe" → "J*** D**"
 */
function maskName(name) {
  if (!name || typeof name !== 'string') return '***';
  return name.split(/\s+/).map(part => {
    if (part.length <= 1) return '*';
    return part[0] + '*'.repeat(part.length - 1);
  }).join(' ');
}

/**
 * Masks a generic value — keeps first and last character, masks middle.
 */
function maskValue(value) {
  if (!value) return '***';
  const str = String(value);
  if (str.length <= 2) return '*'.repeat(str.length);
  return str[0] + '*'.repeat(str.length - 2) + str[str.length - 1];
}

/**
 * Masks known PII fields in an object for safe logging.
 * Returns a new object with sensitive fields masked.
 *
 * @param {object} obj - Object potentially containing PII
 * @param {object} [options] - Override which fields to mask
 * @returns {object} New object with PII fields masked
 */
function maskObject(obj, options) {
  if (!obj || typeof obj !== 'object') return obj;

  const emailFields = new Set(['email', 'workEmail', 'personalEmail', 'renderedTo', 'renderedCc', 'renderedBcc', 'toRecipients', 'ccRecipients', 'bccRecipients', 'employeeEmail', 'employeeWorkEmail', 'employeePersonalEmail', 'currentSupervisorEmail', 'hiringSupervisorEmail', 'staffingConsultantEmail', 'awardOfferEmailTo', ...(options && options.emailFields || [])]);
  const idFields = new Set(['employeeId', 'pernr', 'lanId', 'employee_employeeId', ...(options && options.idFields || [])]);
  const nameFields = new Set(['employeeName', 'displayName', 'legalFirstName', 'legalLastName', 'preferredName', 'currentSupervisorName', 'hiringSupervisorName', 'staffingConsultantName', ...(options && options.nameFields || [])]);
  const uuidFields = new Set(['bidId', 'ID', ...(options && options.uuidFields || [])]);

  const masked = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === null || value === undefined) {
      masked[key] = value;
    } else if (emailFields.has(key)) {
      masked[key] = maskEmail(String(value));
    } else if (idFields.has(key)) {
      masked[key] = maskEmployeeId(String(value));
    } else if (nameFields.has(key)) {
      masked[key] = maskName(String(value));
    } else if (uuidFields.has(key)) {
      masked[key] = maskUuid(String(value));
    } else {
      masked[key] = value;
    }
  }
  return masked;
}

module.exports = {
  maskEmail,
  maskEmployeeId,
  maskUuid,
  maskName,
  maskValue,
  maskObject
};
