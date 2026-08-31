'use strict';

const cds = require('@sap/cds');
const { SELECT } = cds.ql;
const { trimText } = require('./utils');

const BID_CODE_PAGE_SIZE = 1000;
const BID_CODE_RESULT_LIMIT = 500;
const CACHE_TTL_MS = 60 * 1000;
const bidCodeCache = new WeakMap();

const JOB_STOP_WORDS = new Set([
  'SENIOR', 'JUNIOR', 'NETWORK', 'GRID', 'OPERATIONS', 'OPERATION', 'TEAM', 'CREW',
  'THE', 'AND', 'JOB', 'POSITION', 'ROLE', 'LEVEL', 'CLASSIFICATION'
]);
const HQ_STOP_WORDS = new Set([
  'FIELD', 'STATION', 'CORPORATE', 'OFFICE', 'SERVICE', 'CENTER', 'CENTRE', 'REGIONAL',
  'MAIN', 'HEADQUARTER', 'HEADQUARTERS', 'LOCATION', 'AREA', 'DIVISION', 'BUILDING', 'SITE',
  'THE', 'AND'
]);

function normalizeDate(value) {
  const text = String(value || '').trim();
  return text ? text.slice(0, 10) : '';
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeFullPartTime(value) {
  const normalized = String(value || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  if (normalized === 'FT' || normalized === 'FULLTIME') return 'FT';
  if (normalized === 'PT' || normalized === 'PARTTIME') return 'PT';
  return '';
}

function numericCode(value) {
  const text = trimText(value);
  return /^\d+$/.test(text) ? Number(text) : null;
}

function normalizeToken(token) {
  let text = String(token || '').toUpperCase();
  if (text.startsWith('LINEM')) text = 'LINEMAN';
  if (text.startsWith('ANALY')) text = 'ANALYST';
  if (text.startsWith('APPRENT') || text === 'APPR') text = 'APPRENTICE';
  if (text.startsWith('ENGINEER')) text = 'ENGINEER';
  if (text.startsWith('CLERK')) text = 'CLERK';
  if (text.startsWith('TECHNIC')) text = 'TECHNICIAN';
  return text;
}

function tokenize(value, stopWords) {
  const normalized = String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
  if (!normalized) return [];
  return Array.from(new Set(normalized.split(/\s+/)
    .map(normalizeToken)
    .filter((token) => token.length >= 3 && !stopWords.has(token))));
}

function overlapCount(leftTokens, rightTokens) {
  if (!leftTokens.length || !rightTokens.length) return 0;
  const right = new Set(rightTokens);
  return leftTokens.reduce((count, token) => count + (right.has(token) ? 1 : 0), 0);
}

async function loadAllBidCodes(db) {
  const cached = bidCodeCache.get(db);
  if (cached && Date.now() - cached.loadedAt < CACHE_TTL_MS) return cached.rows;

  const { BidCodes } = db.entities;
  const rows = [];
  let offset = 0;
  while (true) {
    const page = await db.run(
      SELECT.from(BidCodes)
        .columns(
          'ID', 'BidCodeId', 'StartDt', 'EndDt', 'ShortDesc', 'LongDesc', 'JobId',
          'BidGrpCd', 'HdqtrsCd', 'ContractDeptId', 'FullPartTimeCd', 'WorkSchedGrpJB',
          'ShiftCd', 'JobVacMsg'
        )
        .orderBy('BidCodeId')
        .limit(BID_CODE_PAGE_SIZE, offset)
    );
    const current = Array.isArray(page) ? page : [];
    rows.push(...current);
    if (current.length < BID_CODE_PAGE_SIZE) break;
    offset += BID_CODE_PAGE_SIZE;
    if (offset > 100000) break;
  }

  bidCodeCache.set(db, { loadedAt: Date.now(), rows });
  return rows;
}

async function readEligibilityContext(db, requisitionId) {
  const { Requisitions, Positions, JobCodes, Locations } = db.entities;
  const reqRows = await db.run(
    SELECT.from(Requisitions)
      .columns(
        'ID', 'requisitionId', 'bidCode', 'jobCode_code', 'laborAgreementDept',
        'primaryPosition_positionId', 'workSchedule', 'isDeleted'
      )
      .where({ ID: requisitionId, isDeleted: false })
      .limit(1)
  );
  const requisition = reqRows[0];
  if (!requisition) return null;

  const positionRows = requisition.primaryPosition_positionId
    ? await db.run(
      SELECT.from(Positions)
        .columns(
          'positionId', 'positionTitle', 'jobCode_code', 'headquarter_code',
          'fullTimePartTime', 'workSchedule', 'department'
        )
        .where({ positionId: requisition.primaryPosition_positionId })
        .limit(1)
    )
    : [];
  const position = positionRows[0] || {};
  const jobCode = requisition.jobCode_code || position.jobCode_code || '';
  const hqCode = position.headquarter_code || '';

  const [jobRows, hqRows] = await Promise.all([
    jobCode
      ? db.run(SELECT.from(JobCodes).columns('code', 'description').where({ code: jobCode }).limit(1))
      : Promise.resolve([]),
    hqCode
      ? db.run(SELECT.from(Locations).columns('code', 'description').where({ code: hqCode }).limit(1))
      : Promise.resolve([])
  ]);

  return {
    requisition,
    position,
    jobCode,
    jobDescription: (jobRows[0] && jobRows[0].description) || position.positionTitle || '',
    headquarterCode: hqCode,
    headquarterDescription: (hqRows[0] && hqRows[0].description) || '',
    fullPartTime: normalizeFullPartTime(position.fullTimePartTime),
    laborAgreementDept: requisition.laborAgreementDept || '',
    workSchedule: requisition.workSchedule || position.workSchedule || ''
  };
}

function isEffective(row, asOfDate) {
  const start = normalizeDate(row.StartDt);
  const end = normalizeDate(row.EndDt);
  return (!start || start <= asOfDate) && (!end || end >= asOfDate);
}

function displayCandidate(row, score, isCurrent) {
  const bidCode = String(row.BidCodeId);
  const shortDesc = trimText(row.ShortDesc);
  const longDesc = trimText(row.LongDesc);
  const jobVacMsg = trimText(row.JobVacMsg);
  const primary = shortDesc || longDesc || 'Bid Code';
  const context = [
    longDesc && longDesc !== primary ? longDesc : '',
    row.JobId != null ? `Job ${row.JobId}` : '',
    row.HdqtrsCd != null ? `HQ ${row.HdqtrsCd}` : '',
    trimText(row.FullPartTimeCd)
  ].filter(Boolean).join(' | ');
  return {
    bidCode,
    shortDesc,
    longDesc,
    jobVacMsg,
    jobId: row.JobId == null ? null : Number(row.JobId),
    headquarterId: row.HdqtrsCd == null ? null : Number(row.HdqtrsCd),
    contractDeptId: row.ContractDeptId == null ? null : Number(row.ContractDeptId),
    fullPartTime: trimText(row.FullPartTimeCd),
    workScheduleGroup: trimText(row.WorkSchedGrpJB),
    shiftCode: trimText(row.ShiftCd),
    displayText: `${bidCode} - ${primary}`,
    secondaryText: context,
    score: Number(score || 0),
    isCurrent: Boolean(isCurrent),
    isSuggested: false
  };
}

function semanticScore(row, jobTokens, hqTokens) {
  const candidateJobTokens = tokenize(`${row.ShortDesc || ''} ${row.LongDesc || ''} ${row.JobVacMsg || ''}`, JOB_STOP_WORDS);
  const candidateHqTokens = tokenize(`${row.LongDesc || ''} ${row.JobVacMsg || ''}`, HQ_STOP_WORDS);
  const jobOverlap = overlapCount(jobTokens, candidateJobTokens);
  const hqOverlap = overlapCount(hqTokens, candidateHqTokens);
  return { jobOverlap, hqOverlap };
}

async function getBidCodeEligibility(db, requisitionId, options = {}) {
  const context = await readEligibilityContext(db, requisitionId);
  if (!context) {
    const error = new Error('Requisition not found.');
    error.statusCode = 404;
    throw error;
  }

  const allBidCodes = await loadAllBidCodes(db);
  const asOfDate = options.asOfDate || todayIso();
  const currentBidCode = trimText(context.requisition.bidCode);
  const currentRow = currentBidCode
    ? allBidCodes.find((row) => String(row.BidCodeId) === currentBidCode)
    : null;

  let candidates = allBidCodes.filter((row) => isEffective(row, asOfDate));
  const ftpt = context.fullPartTime;
  if (ftpt) {
    const ftMatches = candidates.filter((row) => normalizeFullPartTime(row.FullPartTimeCd) === ftpt);
    if (ftMatches.length > 0) candidates = ftMatches;
  }

  const exactJobId = numericCode(context.jobCode) || (currentRow && currentRow.JobId != null ? Number(currentRow.JobId) : null);
  const exactHqId = numericCode(context.headquarterCode) || (currentRow && currentRow.HdqtrsCd != null ? Number(currentRow.HdqtrsCd) : null);
  const exactContractDept = numericCode(context.laborAgreementDept);
  const jobTokens = tokenize(`${context.jobDescription || ''} ${context.position.positionTitle || ''}`, JOB_STOP_WORDS);
  const hqTokens = tokenize(context.headquarterDescription, HQ_STOP_WORDS);

  let usedExactJob = false;
  let usedExactHq = false;
  let usedSemanticJob = false;
  let usedSemanticHq = false;
  let usedContract = false;

  if (exactJobId != null) {
    usedExactJob = true;
    candidates = candidates.filter((row) => Number(row.JobId) === exactJobId);
  } else if (jobTokens.length > 0) {
    const matches = candidates.filter((row) => semanticScore(row, jobTokens, []).jobOverlap > 0);
    if (matches.length > 0) {
      candidates = matches;
      usedSemanticJob = true;
    } else {
      // Job is the primary business discriminator. If a non-numeric Job master value cannot
      // be related semantically, fail closed rather than exposing unrelated HQ/FTPT Bid Codes.
      candidates = [];
    }
  }

  if (exactHqId != null) {
    usedExactHq = true;
    candidates = candidates.filter((row) => Number(row.HdqtrsCd) === exactHqId);
  } else if (hqTokens.length > 0) {
    const matches = candidates.filter((row) => semanticScore(row, [], hqTokens).hqOverlap > 0);
    if (matches.length > 0) {
      candidates = matches;
      usedSemanticHq = true;
    }
  }

  if (exactContractDept != null) {
    const matches = candidates.filter((row) => Number(row.ContractDeptId) === exactContractDept);
    if (matches.length > 0) {
      candidates = matches;
      usedContract = true;
    }
  }

  // If none of the job/HQ dimensions can be related, do not expose the whole Bid Code master.
  const hasBusinessMatch = usedExactJob || usedExactHq || usedSemanticJob || usedSemanticHq || usedContract;
  if (!hasBusinessMatch) candidates = [];

  const scored = candidates.map((row) => {
    const semantic = semanticScore(row, jobTokens, hqTokens);
    let score = 0;
    if (ftpt && normalizeFullPartTime(row.FullPartTimeCd) === ftpt) score += 10;
    if (exactJobId != null && Number(row.JobId) === exactJobId) score += 100;
    score += semantic.jobOverlap * 50;
    if (exactHqId != null && Number(row.HdqtrsCd) === exactHqId) score += 80;
    score += semantic.hqOverlap * 35;
    if (exactContractDept != null && Number(row.ContractDeptId) === exactContractDept) score += 20;
    if (currentBidCode && String(row.BidCodeId) === currentBidCode) score += 200;
    return { row, score };
  }).sort((a, b) => b.score - a.score || Number(a.row.BidCodeId) - Number(b.row.BidCodeId));

  const fullCandidateCount = scored.length;
  const resultRows = scored.slice(0, BID_CODE_RESULT_LIMIT).map((entry) =>
    displayCandidate(entry.row, entry.score, currentBidCode && String(entry.row.BidCodeId) === currentBidCode)
  );

  // Keep an existing configured value visible even if the current Position context no longer matches it.
  if (currentRow && !resultRows.some((row) => row.bidCode === currentBidCode)) {
    resultRows.unshift(displayCandidate(currentRow, 0, true));
  } else if (currentBidCode && !currentRow) {
    resultRows.unshift({
      bidCode: currentBidCode,
      shortDesc: '',
      longDesc: '',
      jobVacMsg: '',
      jobId: null,
      headquarterId: null,
      contractDeptId: null,
      fullPartTime: '',
      workScheduleGroup: '',
      shiftCode: '',
      displayText: `${currentBidCode} - Current legacy value`,
      secondaryText: 'Existing value is not present in the current Bid Code master.',
      score: 0,
      isCurrent: true,
      isSuggested: false
    });
  }

  let matchLevel = 'NONE';
  if (usedExactJob && usedExactHq) matchLevel = 'EXACT';
  else if (usedExactJob || usedExactHq || usedSemanticJob || usedSemanticHq) matchLevel = 'RELATED';
  else if (usedContract) matchLevel = 'RELATED';

  // Auto-prepopulation is deliberately conservative: only a unique match backed by
  // authoritative numeric Job ID + Headquarters ID is auto-selected. Semantic matches
  // still constrain the dropdown but require an explicit user selection.
  const suggestedBidCode = fullCandidateCount === 1 && usedExactJob && usedExactHq
    ? String(scored[0].row.BidCodeId)
    : '';
  if (suggestedBidCode) {
    const suggestion = resultRows.find((row) => row.bidCode === suggestedBidCode);
    if (suggestion) suggestion.isSuggested = true;
  }

  const basis = [];
  if (usedExactJob) basis.push('Job ID');
  else if (usedSemanticJob) basis.push('Job description');
  if (usedExactHq) basis.push('Headquarters ID');
  else if (usedSemanticHq) basis.push('Headquarters description');
  if (ftpt) basis.push('FT/PT');
  if (usedContract) basis.push('Labor Agreement Dept');
  basis.push('effective date');

  let message;
  if (fullCandidateCount === 0) {
    message = `No related effective Bid Codes were found for ${context.jobCode || context.jobDescription || 'the Job'}, ${context.headquarterCode || context.headquarterDescription || 'the Headquarters'}${ftpt ? `, ${ftpt}` : ''}.`;
  } else if (suggestedBidCode) {
    message = `1 exact effective Bid Code was found using ${basis.join(', ')}. Bid Code ${suggestedBidCode} is suggested.`;
  } else if (fullCandidateCount === 1) {
    message = `1 related effective Bid Code was found using ${basis.join(', ')}. Review and select it before saving or submitting.`;
  } else {
    message = `${fullCandidateCount} related effective Bid Codes were found using ${basis.join(', ')}. Select the appropriate Bid Code.`;
    if (fullCandidateCount > BID_CODE_RESULT_LIMIT) {
      message += ` The first ${BID_CODE_RESULT_LIMIT} highest-ranked matches are shown.`;
    }
  }

  return {
    suggestedBidCode,
    candidateCount: fullCandidateCount,
    returnedCount: resultRows.length,
    matchLevel,
    message,
    context: {
      requisitionId: context.requisition.requisitionId || '',
      jobCode: context.jobCode || '',
      jobDescription: context.jobDescription || '',
      headquarterCode: context.headquarterCode || '',
      headquarterDescription: context.headquarterDescription || '',
      fullPartTime: ftpt || '',
      laborAgreementDept: context.laborAgreementDept || ''
    },
    candidates: resultRows,
    eligibleBidCodes: new Set(scored.map((entry) => String(entry.row.BidCodeId)))
  };
}

async function resolveBidCodeForRequisition(db, requisitionId, requestedValue) {
  const eligibility = await getBidCodeEligibility(db, requisitionId);
  const requested = trimText(requestedValue);
  // Preserve an existing value when the UI did not change it. This avoids breaking historical data
  // while all newly selected values remain governed by the eligibility set below.
  const reqRows = await db.run(SELECT.from(db.entities.Requisitions).columns('bidCode').where({ ID: requisitionId }).limit(1));
  const persistedCurrent = trimText(reqRows[0] && reqRows[0].bidCode);
  if (requested && persistedCurrent && requested === persistedCurrent) return persistedCurrent;

  if (requested) {
    if (!/^\d+$/.test(requested)) {
      const error = new Error('Select a Bid Code from the related Bid Code list.');
      error.statusCode = 400;
      throw error;
    }
    if (!eligibility.eligibleBidCodes.has(String(Number(requested)))) {
      const error = new Error(`Bid Code ${requested} is not related to this Requisition's Job, Headquarters and FT/PT context.`);
      error.statusCode = 400;
      throw error;
    }
    return String(Number(requested));
  }

  if (persistedCurrent) return persistedCurrent;
  return eligibility.suggestedBidCode || null;
}

function toActionResponse(eligibility) {
  return {
    suggestedBidCode: eligibility.suggestedBidCode || '',
    candidateCount: eligibility.candidateCount || 0,
    returnedCount: eligibility.returnedCount || 0,
    matchLevel: eligibility.matchLevel || 'NONE',
    message: eligibility.message || '',
    candidatesJson: JSON.stringify(eligibility.candidates || [])
  };
}

function onGetEligibleBidCodes(db) {
  return async (req) => {
    const requisitionId = req.params[0] && req.params[0].ID;
    if (!requisitionId) return req.error(400, 'Requisition ID is missing.');
    const eligibility = await getBidCodeEligibility(db, requisitionId);
    return toActionResponse(eligibility);
  };
}

module.exports = {
  normalizeFullPartTime,
  getBidCodeEligibility,
  resolveBidCodeForRequisition,
  onGetEligibleBidCodes,
  toActionResponse
};
