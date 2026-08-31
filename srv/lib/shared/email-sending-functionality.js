'use strict';

const cds = require('@sap/cds');
const LOG = cds.log('EmailService');

/**
 * Shared email functionality used by both CandidateService and CjbtService.
 *
 * Responsibilities:
 * - Load template resources (variables, recipient groups, text blocks)
 * - Resolve and replace legacy tokens in email templates
 * - Normalize body text to HTML
 * - Render a complete template (subject, body, to, cc, bcc)
 * - Log an email to the EmailLogs entity
 */

// ─── Token Helpers ───────────────────────────────────────────────────────────

function canonicalTokenName(value) {
  return String(value || '').trim().replace(/^<|>$/g, '').toLowerCase();
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ─── Template Resource Loading ───────────────────────────────────────────────

/**
 * Loads the email variable dictionary, recipient groups, and text blocks
 * from the database. Both services use the same entity set.
 */
async function loadTemplateResources(db) {
  const { EmailTemplateVariables, EmailRecipientGroups, EmailTextBlocks } = db.entities;
  const [variableRows, recipientRows, blockRows] = await Promise.all([
    EmailTemplateVariables ? db.read(EmailTemplateVariables).where({ enabled: true }) : [],
    EmailRecipientGroups ? db.read(EmailRecipientGroups).where({ enabled: true }) : [],
    EmailTextBlocks ? db.read(EmailTextBlocks).where({ enabled: true }) : []
  ]);

  const dictionary = new Map();
  (variableRows || []).forEach((row) => {
    const names = [row.canonicalName, row.displayToken]
      .concat(String(row.aliases || '').split(/[;,|]/g))
      .map(canonicalTokenName)
      .filter(Boolean);
    names.forEach((name) => dictionary.set(name, row));
  });

  const recipients = new Map();
  (recipientRows || []).forEach((row) => {
    const key = String(row.symbolicName || '').trim().replace(/^\[|\]$/g, '').toLowerCase();
    if (key) recipients.set(key, row.emailAddress || '');
  });

  const blocks = new Map();
  (blockRows || []).forEach((row) => {
    const key = canonicalTokenName(row.symbolicName);
    if (key) blocks.set(key, row.symbolicText || '');
  });

  return { dictionary, recipients, blocks };
}

// ─── Token Resolution ────────────────────────────────────────────────────────

function resolveAngleToken(rawToken, resources, context, unresolved) {
  const key = canonicalTokenName(rawToken);
  const definition = resources.dictionary.get(key);
  let value = '';

  if (definition) {
    const type = String(definition.resolutionType || '').toUpperCase();
    if (type === 'TEXT_BLOCK') {
      value = resources.blocks.get(canonicalTokenName(definition.resolverKey || key)) || '';
    } else if (type === 'DATA_FIELD' || type === 'DERIVED') {
      value = context[String(definition.resolverKey || '').trim()];
    } else if (type === 'DEFAULT') {
      value = definition.defaultValue;
    }
    if (value === null || value === undefined || value === '') value = definition.defaultValue || '';
  } else if (resources.blocks.has(key)) {
    value = resources.blocks.get(key);
  }

  if (value === null || value === undefined || value === '') {
    const fallback = definition && definition.defaultValue || `[UNMAPPED:${key.toUpperCase()}]`;
    unresolved.add(key);
    return fallback;
  }
  if (String(value).startsWith('[UNMAPPED:')) unresolved.add(key);
  return String(value);
}

/**
 * Replaces all token formats in a text string:
 * - [SquareBracket] → recipient group lookup
 * - <AngleBracket> → variable dictionary + text block resolution
 * - {{DoubleCurly}} → direct context key lookup
 */
function replaceLegacyTokens(text, resources, context) {
  let result = String(text || '');
  const unresolved = new Set();

  // [SquareBracket] → recipient groups
  result = result.replace(/\[([^\[\]\r\n]+)\]/g, function (match, token) {
    const key = String(token || '').trim().toLowerCase();
    if (resources.recipients.has(key)) return String(resources.recipients.get(key) || '');
    unresolved.add(`[${key}]`);
    return `[UNMAPPED:${key.toUpperCase()}]`;
  });

  // <AngleBracket> → variable dictionary
  result = result.replace(/<([^<>\r\n]+)>/g, function (match, token) {
    return resolveAngleToken(token, resources, context, unresolved);
  });

  // {{DoubleCurly}} → direct context lookup
  result = result.replace(/\{\{([^{}]+)\}\}/g, function (match, token) {
    const key = String(token || '').trim();
    const direct = context[key] !== undefined ? context[key] : context[key.toLowerCase()];
    return direct === null || direct === undefined || direct === '' ? `[UNMAPPED:${key.toUpperCase()}]` : String(direct);
  });

  return { value: result, unresolved: Array.from(unresolved).sort() };
}

// ─── HTML Normalization ──────────────────────────────────────────────────────

/**
 * Converts legacy plain-text email body (with RTF escape sequences)
 * into clean HTML paragraphs and lists.
 */
function normalizeLegacyBodyHtml(value) {
  const text = String(value || '')
    .replace(/_x000D_/gi, '\n')
    .replace(/\\line\b/gi, '\n')
    .replace(/\\par\b/gi, '\n\n')
    .replace(/\\tab\b/gi, '    ')
    .replace(/\\brdrs\b/gi, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const lines = text.split('\n');
  const html = [];
  let inList = false;
  const closeList = () => { if (inList) { html.push('</ul>'); inList = false; } };

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      html.push('<p><br></p>');
      return;
    }
    if (/^[•\-]\s+/.test(trimmed)) {
      if (!inList) { html.push('<ul>'); inList = true; }
      html.push(`<li>${escapeHtml(trimmed.replace(/^[•\-]\s+/, ''))}</li>`);
      return;
    }
    closeList();
    const linked = escapeHtml(trimmed).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank">$1</a>');
    html.push(`<p>${linked}</p>`);
  });
  closeList();
  return html.join('');
}

// ─── Template Rendering ──────────────────────────────────────────────────────

/**
 * Renders a complete email template against a context object.
 * Returns rendered subject, body (HTML), to, cc, bcc, and unresolved tokens.
 *
 * @param {object} db - Database connection
 * @param {object} template - Email template row (subject, body, emTo, ccRecipients, bccRecipients)
 * @param {object} context - Data context for token replacement
 * @param {object} [resources] - Pre-loaded resources (optional, will load if not provided)
 * @returns {{ renderedSubject, renderedBodyHtml, renderedTo, renderedCc, renderedBcc, unresolved }}
 */
async function renderTemplate(db, template, context, resources) {
  if (!resources) {
    resources = await loadTemplateResources(db);
  }

  const subjectRender = replaceLegacyTokens(template.subject || '', resources, context);
  const bodyRender = replaceLegacyTokens(template.body || '', resources, context);
  const toRender = replaceLegacyTokens(template.emTo || '', resources, context);
  const ccRender = replaceLegacyTokens(template.ccRecipients || '', resources, context);
  const bccRender = replaceLegacyTokens(template.bccRecipients || '', resources, context);

  const unresolved = Array.from(new Set([
    ...subjectRender.unresolved, ...bodyRender.unresolved, ...toRender.unresolved,
    ...ccRender.unresolved, ...bccRender.unresolved
  ])).sort();

  return {
    renderedSubject: subjectRender.value,
    renderedBodyHtml: normalizeLegacyBodyHtml(bodyRender.value),
    renderedTo: toRender.value,
    renderedCc: ccRender.value,
    renderedBcc: bccRender.value,
    unresolved
  };
}

// ─── Email Logging ───────────────────────────────────────────────────────────

/**
 * Creates an EmailLogs entry. This is the common "send" action for both services.
 *
 * @param {object} db - Database connection
 * @param {object} params - { bidId, bidEventId, templateId, actionType, actionReasonId,
 *                            actionReasonCode, actionReasonDescription, renderedSubject,
 *                            renderedBodyHtml, renderedTo, renderedCc, renderedBcc, variables }
 * @param {string} userId - Authenticated user ID
 * @returns {{ success, message, messageId }}
 */
async function logEmail(db, params, userId) {
  const { EmailLogs } = db.entities;
  if (!EmailLogs) throw new Error('EmailLogs entity is unavailable.');

  const now = new Date().toISOString();
  const messageId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;

  await db.create(EmailLogs).entries({
    templateCode: params.templateId || null,
    status: 'Logged',
    bidId: params.bidId || null,
    bidEventId: params.bidEventId || null,
    actionType: params.actionType == null ? null : Number(params.actionType),
    actionReasonId: params.actionReasonId == null ? null : Number(params.actionReasonId),
    actionReasonCode: params.actionReasonCode || null,
    actionReasonDescription: params.actionReasonDescription || null,
    loggedBy: userId || 'anonymous',
    loggedAt: now,
    toRecipients: params.renderedTo || '',
    ccRecipients: params.renderedCc || '',
    bccRecipients: params.renderedBcc || '',
    subject: params.renderedSubject || '',
    body: params.renderedBodyHtml || '',
    contextJson: params.variables || '{}',
    queuedAt: now
  });

  return { success: true, message: 'Email communication logged.', messageId };
}

// ─── File-based Email Output (Development) ───────────────────────────────────

const path = require('path');
const fs = require('fs');

/**
 * Writes an email as an HTML file to the /emails folder.
 * Used in development when EMAIL_TRANSPORT=file.
 */
function writeEmailFile(params) {
  const emailDir = path.resolve(process.cwd(), 'emails');
  if (!fs.existsSync(emailDir)) fs.mkdirSync(emailDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `${timestamp}_${(params.templateId || 'email').replace(/\s+/g, '_')}.html`;
  const filePath = path.join(emailDir, fileName);

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>${escapeHtml(params.renderedSubject || 'No Subject')}</title></head>
<body>
<div style="background:#f5f5f5;padding:12px;margin-bottom:16px;font-family:monospace;font-size:12px;">
  <strong>To:</strong> ${escapeHtml(params.renderedTo || '')}<br>
  <strong>CC:</strong> ${escapeHtml(params.renderedCc || '')}<br>
  <strong>BCC:</strong> ${escapeHtml(params.renderedBcc || '')}<br>
  <strong>Subject:</strong> ${escapeHtml(params.renderedSubject || '')}<br>
  <strong>Template:</strong> ${escapeHtml(params.templateId || 'N/A')}<br>
  <strong>Bid ID:</strong> ${escapeHtml(params.bidId || 'N/A')}<br>
  <strong>Logged By:</strong> ${escapeHtml(params.loggedBy || 'N/A')}<br>
  <strong>Timestamp:</strong> ${new Date().toISOString()}
</div>
<hr>
${params.renderedBodyHtml || '<p>(empty body)</p>'}
</body>
</html>`;

  fs.writeFileSync(filePath, html, 'utf8');
  LOG.info('Email written to file:', filePath);
  return filePath;
}

/**
 * Sends/logs an email.
 * Always logs to EmailLogs.
 * If EMAIL_TRANSPORT=file, also writes an HTML file to /emails with timestamp.
 */
async function sendEmail(db, params, userId) {
  // Guard: skip actual sending/logging/file-write if ENABLE_EMAIL is not 'true'
  // Preview and template rendering still work — only the delivery is gated.
  const emailEnabled = String(process.env.ENABLE_EMAIL || '').trim().toLowerCase() === 'true';
  if (!emailEnabled) {
    LOG.info('[Email] Delivery disabled (ENABLE_EMAIL is not true). Skipping send/log/file.');
    return { success: true, message: 'Email delivery disabled by configuration.', emailLogId: null };
  }

  // Log to EmailLogs
  const result = await logEmail(db, params, userId);

  if (String(process.env.EMAIL_TRANSPORT || '').trim().toLowerCase() === 'file') {
    const filePath = writeEmailFile({ ...params, loggedBy: userId });
    result.message = `Email saved to file: ${filePath}`;
    LOG.info(`[Email] FILE mode — written to ${filePath}`);
  } else {
    result.message = `Email sent to ${params.renderedTo || '(no recipients)'}.`;
    LOG.info(`[Email] Logged and sent to ${params.renderedTo}`);
  }

  return result;
}

// ─── Exports ─────────────────────────────────────────────────────────────────

module.exports = {
  canonicalTokenName,
  escapeHtml,
  loadTemplateResources,
  replaceLegacyTokens,
  normalizeLegacyBodyHtml,
  renderTemplate,
  logEmail,
  sendEmail
};

