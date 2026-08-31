'use strict';

const upper = (value) => String(value == null ? '' : value).trim().toUpperCase();
const PRIORITY_CODE_PATTERN = /^[A-Z0-9]{1,3}$/;

const priorityGroup = (code) => {
  if (!code) return 3;
  if (!PRIORITY_CODE_PATTERN.test(code)) return 2;
  if (/^[A-Z]/.test(code)) return 0;
  return 1;
};

/**
 * Compare priority codes using the established business order:
 * alphabetic/alphanumeric priorities first, numeric priorities second,
 * invalid values next, and blanks last. Codes within a group use a natural,
 * case-insensitive comparison so values such as A1, A2, and A10 are stable.
 */
const comparePriorityCodes = (leftValue, rightValue) => {
  const left = upper(leftValue);
  const right = upper(rightValue);
  const groupDifference = priorityGroup(left) - priorityGroup(right);
  if (groupDifference) return groupDifference;
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
};

/**
 * Backward-compatible scalar rank for callers that still need a numeric key.
 * Bid sequencing itself uses comparePriorityCodes to avoid collisions between
 * valid two- and three-character priority values.
 */
const priorityRank = (value) => {
  const code = upper(value);
  const group = priorityGroup(code);
  if (group === 3) return 3000000;
  if (group === 2) return 2000000;
  const encoded = [...code].reduce((total, character) => {
    const valuePart = /[A-Z]/.test(character)
      ? character.charCodeAt(0) - 64
      : 27 + Number(character);
    return total * 37 + valuePart;
  }, 0);
  return group * 1000000 + encoded;
};

const compareTieBreakCode = (leftValue, rightValue) => {
  const left = String(leftValue == null ? '' : leftValue).trim();
  const right = String(rightValue == null ? '' : rightValue).trim();
  if (!left && right) return 1;
  if (left && !right) return -1;
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
};

const compareBidsForSequence = (left, right) =>
  comparePriorityCodes(left && left.bidPriority, right && right.bidPriority) ||
  compareTieBreakCode(left && left.tieBreakCode, right && right.tieBreakCode) ||
  String(left && left.submissionDateTime || '').localeCompare(String(right && right.submissionDateTime || '')) ||
  String(left && left.bidEventId || '').localeCompare(String(right && right.bidEventId || ''), undefined, { numeric: true }) ||
  String(left && left.ID || '').localeCompare(String(right && right.ID || ''));

/**
 * Persist the posting-wide sequence used by all Bid list views. The sequence is
 * recalculated only after productive priority processing or a manual priority
 * override; user table sorting never changes this persisted business order.
 */
const resequencePostingBids = async (db, postingId) => {
  if (!db || !postingId || !db.entities || !db.entities.BidSubmissions) {
    return { postingId: postingId || '', bidCount: 0, updatedCount: 0 };
  }

  const { BidSubmissions } = db.entities;
  const rows = await db.read(BidSubmissions)
    .columns('ID', 'bidEventId', 'bidPriority', 'bidSequence', 'tieBreakCode', 'submissionDateTime')
    .where({ posting_ID: postingId, isDeleted: false });

  const sorted = [...(rows || [])].sort(compareBidsForSequence);
  let updatedCount = 0;
  for (let index = 0; index < sorted.length; index += 1) {
    const sequence = index + 1;
    if (Number(sorted[index].bidSequence || 0) === sequence) continue;
    await db.update(BidSubmissions)
      .set({ bidSequence: sequence })
      .where({ ID: sorted[index].ID });
    updatedCount += 1;
  }

  return {
    postingId,
    bidCount: sorted.length,
    updatedCount
  };
};

module.exports = {
  priorityRank,
  comparePriorityCodes,
  compareTieBreakCode,
  compareBidsForSequence,
  resequencePostingBids
};
