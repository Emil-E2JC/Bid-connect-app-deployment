'use strict';

/**
 * Governed Bid priority scenario determination.
 *
 * Business order:
 * 1. Transfer when the Position Career Stage is one of the configured transfer stages.
 * 2. Transfer when the Requisition Bid Code resolves to a BidCodes row whose
 *    FullPartTimeCd is PT or IN.
 * 3. Otherwise derive IBEW/ESC from the Position Union code.
 *
 * The scenario is intentionally derived from business/master data. Persisted
 * Posting.priorityScenario is an outcome/audit field, not an input override.
 */

const TRANSFER_CAREER_STAGES = new Set(['50002135', '50010000', '50010005']);
const TRANSFER_BID_CODE_FULL_PART_TIME_CODES = new Set(['PT', 'IN']);

const normalize = (value) => String(value == null ? '' : value).trim().toUpperCase();

const classifyUnionScenario = (value) => {
  const normalized = normalize(value);
  if (!normalized) return '';
  if (normalized.includes('IBEW')) return 'IBEW';
  if (normalized.includes('ESC')) return 'ESC';
  return '';
};

const isTransferCareerStage = (value) => TRANSFER_CAREER_STAGES.has(normalize(value));
const isTransferBidCodeFullPartTime = (value) => TRANSFER_BID_CODE_FULL_PART_TIME_CODES.has(normalize(value));

const resolvePriorityScenarioDetails = ({ careerStage, bidCodeFullPartTimeCd, unionCode }) => {
  const normalizedCareerStage = normalize(careerStage);
  const normalizedBidCodeFullPartTimeCd = normalize(bidCodeFullPartTimeCd);
  const normalizedUnionCode = normalize(unionCode);

  if (isTransferCareerStage(normalizedCareerStage)) {
    return {
      scenario: 'TRANSFER',
      reason: 'POSITION_CAREER_STAGE',
      careerStage: normalizedCareerStage,
      bidCodeFullPartTimeCd: normalizedBidCodeFullPartTimeCd,
      unionCode: normalizedUnionCode
    };
  }

  if (isTransferBidCodeFullPartTime(normalizedBidCodeFullPartTimeCd)) {
    return {
      scenario: 'TRANSFER',
      reason: 'BID_CODE_FULL_PART_TIME',
      careerStage: normalizedCareerStage,
      bidCodeFullPartTimeCd: normalizedBidCodeFullPartTimeCd,
      unionCode: normalizedUnionCode
    };
  }

  const unionScenario = classifyUnionScenario(normalizedUnionCode);
  if (unionScenario) {
    return {
      scenario: unionScenario,
      reason: 'POSITION_UNION',
      careerStage: normalizedCareerStage,
      bidCodeFullPartTimeCd: normalizedBidCodeFullPartTimeCd,
      unionCode: normalizedUnionCode
    };
  }

  throw new Error('Position Union could not be classified as IBEW or ESC for priority processing.');
};

/**
 * Resolve the Bid Code master FullPartTimeCd. BidConnect Requisition.bidCode
 * stores the business BidCodeId as a string, while the master uses Integer.
 */
const readBidCodeFullPartTimeCd = async (db, bidCode) => {
  const normalizedBidCode = String(bidCode == null ? '' : bidCode).trim();
  if (!normalizedBidCode || !/^\d+$/.test(normalizedBidCode) || !db || !db.entities || !db.entities.BidCodes) {
    return '';
  }

  const rows = await db.read(db.entities.BidCodes)
    .columns('BidCodeId', 'FullPartTimeCd')
    .where({ BidCodeId: Number(normalizedBidCode) })
    .limit(1);
  return normalize(rows && rows[0] && rows[0].FullPartTimeCd);
};

/**
 * Return a union classification value containing both the technical code and
 * the friendly Union description. Some BidConnect source codes (for example
 * UN_LOCAL1240) do not themselves contain the IBEW/ESC family marker.
 */
const readUnionClassificationValue = async (db, unionCode) => {
  const sourceCode = String(unionCode == null ? '' : unionCode).trim();
  const normalizedCode = normalize(sourceCode);
  if (!normalizedCode || !db || !db.entities || !db.entities.Unions) return normalizedCode;

  const rows = await db.read(db.entities.Unions)
    .columns('code', 'description')
    .where({ code: sourceCode })
    .limit(1);
  const description = normalize(rows && rows[0] && rows[0].description);
  return [normalizedCode, description].filter(Boolean).join(' ');
};

module.exports = {
  TRANSFER_CAREER_STAGES,
  TRANSFER_BID_CODE_FULL_PART_TIME_CODES,
  classifyUnionScenario,
  isTransferCareerStage,
  isTransferBidCodeFullPartTime,
  normalize,
  readBidCodeFullPartTimeCd,
  readUnionClassificationValue,
  resolvePriorityScenarioDetails
};
