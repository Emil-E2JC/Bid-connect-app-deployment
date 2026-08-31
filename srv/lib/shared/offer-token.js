'use strict';

const crypto = require('crypto');

/**
 * Offer Token Module — generates and verifies HMAC-signed tokens for
 * email-based offer accept/decline buttons.
 *
 * Token format: base64url({ bidId, decision, exp }) + '.' + hmacSignature
 *
 * Security:
 *  - HMAC-SHA256 signed with server-side secret (tamper-proof)
 *  - Time-limited expiry (default 7 days)
 *  - One-time use enforced by caller (mark as consumed in DB)
 */

// Secret for signing tokens. In production, set OFFER_TOKEN_SECRET env var.
// Falls back to a derived key from VCAP or a dev-only default.
const TOKEN_SECRET = process.env.OFFER_TOKEN_SECRET
  || process.env.VCAP_APPLICATION && crypto.createHash('sha256').update(process.env.VCAP_APPLICATION).digest('hex')
  || 'bidconnect-offer-token-dev-secret-change-in-prod';

const DEFAULT_EXPIRY_DAYS = 7;

/**
 * Generates a signed offer response token.
 *
 * @param {object} params
 * @param {string} params.bidId - Bid UUID
 * @param {string} params.decision - 'Accepted' or 'Declined'
 * @param {number} [params.expiryDays] - Token validity in days (default 7)
 * @returns {string} Signed token string (URL-safe)
 */
function generateOfferToken(params) {
  const { bidId, decision, expiryDays } = params;

  const exp = Date.now() + (expiryDays || DEFAULT_EXPIRY_DAYS) * 24 * 60 * 60 * 1000;

  const payload = JSON.stringify({
    bidId,
    decision,
    exp
  });

  const payloadBase64 = Buffer.from(payload, 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payloadBase64)
    .digest('base64url');

  return `${payloadBase64}.${signature}`;
}

/**
 * Verifies and decodes a signed offer response token.
 *
 * @param {string} token - The token from the URL query param
 * @returns {{ valid: boolean, payload?: object, error?: string }}
 */
function verifyOfferToken(token) {
  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'Token is missing.' };
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, error: 'Invalid token format.' };
  }

  const [payloadBase64, signature] = parts;

  // Verify signature
  const expectedSignature = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payloadBase64)
    .digest('base64url');

  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))) {
    return { valid: false, error: 'Invalid token signature.' };
  }

  // Decode payload
  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadBase64, 'base64url').toString('utf8'));
  } catch (e) {
    return { valid: false, error: 'Token payload is corrupt.' };
  }

  // Check expiry
  if (!payload.exp || Date.now() > payload.exp) {
    return { valid: false, error: 'Token has expired.' };
  }

  // Validate required fields
  if (!payload.bidId || !payload.decision) {
    return { valid: false, error: 'Token payload is incomplete.' };
  }

  return { valid: true, payload };
}

module.exports = { generateOfferToken, verifyOfferToken };
