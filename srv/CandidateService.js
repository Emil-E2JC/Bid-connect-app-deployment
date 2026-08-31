'use strict';

const cds = require('@sap/cds');
const LOG = cds.log('CandidateService');
const { getDb } = require('./lib/shared/db');

const candidateHandlers = require('./lib/handlers/candidate');

// Virtual fields that are computed after READ — not persisted in DB.
const VIRTUAL_POSTING_FIELDS = new Set([
  'submitBidTitle',
  'currentUserBidStatus',
  'currentUserBidId',
  'currentUserBidDisposition',
  'bidCodeNotes'
]);

const VIRTUAL_BID_FIELDS = new Set([
  'requisitionStatus',
  'totalBidsForPosting'
]);

module.exports = cds.service.impl(async function () {
  const db = await getDb();
  const { Postings, Bids } = this.entities;

  // ─── Media: ResumeAttachments stream download from OpenText ──────────────────
  const { ResumeAttachments } = this.entities;
  const { uploadDocument, downloadDocument } = require('./lib/shared/document-store');

  this.on('READ', ResumeAttachments, async (req, next) => {
    // Intercept media stream requests (GET .../ResumeAttachments(id)/content or navigation)
    LOG.info('ResumeAttachments READ handler hit. columns:', JSON.stringify(req.query?.SELECT?.columns), 'params:', JSON.stringify(req.params));
    const columns = req.query?.SELECT?.columns;
    const isMediaRequest = columns && columns.some(
      c => (c.ref && c.ref[c.ref.length - 1] === 'content') || c === 'content'
    );
    if (!isMediaRequest) return next();

    const key = req.params?.[0];
    const ID = typeof key === 'object' ? key.ID : key;
    if (!ID) return next();

    const attachments = await db.read(db.entities.ResumeAttachments).where({ ID }).limit(1);
    const attachment = attachments[0];
    LOG.info('ResumeAttachments lookup result:', JSON.stringify(attachment));
    if (!attachment || !attachment.storagePath) {
      return req.error(404, 'Resume file not found or not yet uploaded.');
    }

    // Download from OpenText using storagePath (objectId)
    const result = await downloadDocument(attachment.storagePath);
    if (!result.success) {
      LOG.error('Resume download from OpenText failed:', result.message);
      return req.error(500, 'Failed to retrieve document from storage.');
    }

    // Return as a Readable stream — CAP streaming middleware expects this
    const { Readable } = require('stream');
    const stream = new Readable();
    stream.push(result.content);
    stream.push(null);

    // Set media type for CAP's response headers
    stream.$mediaContentType = result.contentType || attachment.mediaType || 'application/octet-stream';
    stream.$mediaContentDispositionFilename = attachment.fileName;
    stream.$mediaContentDispositionType = 'attachment';

    return stream;
  });

  // ─── READ: Generic delegation for @cds.persistence.skip entities ───────────
  this.on('READ', '*', async (req) => {
    return db.run(req.query);
  });

  // ─── Security: scope Bids to the signed-in employee ────────────────────────
  this.before('READ', Bids, async (req) => {
    try {
      const userPernr = await candidateHandlers.getUserPernr(db, req);
      req.query.where({ employee_employeeId: userPernr, isDeleted: false });
    } catch (error) {
      return req.error(403, 'Access Denied: unable to verify identity.');
    }

    // Strip virtual fields from $select — they are populated after READ.
    const select = req.query && req.query.SELECT;
    if (select && select.columns) {
      select.columns = select.columns.filter(col => {
        const name = typeof col === 'string' ? col : (col.ref && col.ref[col.ref.length - 1]);
        return !VIRTUAL_BID_FIELDS.has(name);
      });
    }
  });

  // ─── Postings: filter active + handle virtual field references in query ────
  this.before('READ', Postings, async (req) => {
    if (!req.params || req.params.length === 0) {
      req.query.where({ isDeleted: false, status: 'Active' });
    }

    const select = req.query && req.query.SELECT;
    if (!select) return;

    // Strip virtual fields from $orderby — sorting on computed fields is not supported.
    if (select.orderBy) {
      select.orderBy = select.orderBy.filter(item => {
        const name = item.ref && item.ref[item.ref.length - 1];
        return !VIRTUAL_POSTING_FIELDS.has(name);
      });
      if (!select.orderBy.length) delete select.orderBy;
    }

    // Strip virtual fields from $select — they are populated after READ.
    if (select.columns) {
      select.columns = select.columns.filter(col => {
        const name = typeof col === 'string' ? col : (col.ref && col.ref[col.ref.length - 1]);
        return !VIRTUAL_POSTING_FIELDS.has(name);
      });
    }

    // Handle filter on currentUserBidStatus — resolve to posting IDs.
    if (select.where && JSON.stringify(select.where).includes('currentUserBidStatus')) {
      try {
        const userPernr = await candidateHandlers.getUserPernr(db, req);
        const candidateBids = await db.read(db.entities.BidSubmissions)
          .columns('ID', 'posting_ID', 'disposition')
          .where({ employee_employeeId: userPernr, isDeleted: false });

        // Build map: postingId → derived status
        const statusByPosting = new Map();
        candidateBids.forEach(bid => {
          const status = String(bid.disposition || '').toLowerCase() === 'withdrawn' ? 'Withdrawn' : 'Applied';
          statusByPosting.set(bid.posting_ID, status);
        });

        // Extract the filter value from the where clause and replace with ID-based filter.
        const filterValue = extractBidStatusFilterValue(select.where);
        if (filterValue !== null) {
          const matchingIds = [...statusByPosting.entries()]
            .filter(([, status]) => status === filterValue)
            .map(([postingId]) => postingId);

          // Remove virtual field tokens from where clause
          select.where = stripVirtualTokens(select.where);

          // Add real ID-based filter
          if (matchingIds.length) {
            req.query.where({ ID: { in: matchingIds } });
          } else {
            req.query.where({ ID: '00000000-0000-0000-0000-000000000000' });
          }
        } else {
          // Unrecognized filter shape — just strip the virtual tokens to avoid DB error.
          select.where = stripVirtualTokens(select.where);
        }
      } catch (error) {
        // If identity cannot be resolved, strip virtual filter to avoid DB error.
        LOG.warn('Unable to resolve virtual filter:', error.message);
        select.where = stripVirtualTokens(select.where);
      }
    }
  });

  this.after('READ', Postings, async (data, req) => {
    const rows = Array.isArray(data) ? data : data ? [data] : [];
    rows.forEach((row) => {
      row.submitBidTitle = `Submit Bid - ${row.postingId || 'Posting'}`;
      row.currentUserBidStatus = '';
      row.currentUserBidId = null;
      row.currentUserBidDisposition = '';
      row.bidCodeNotes = '';
    });

    if (!rows.length) return;

    // The indicator is derived only from the authenticated candidate's Bids.
    try {
      const userPernr = await candidateHandlers.getUserPernr(db, req);
      const postingIds = new Set(rows.map((row) => row.ID).filter(Boolean));

      if (postingIds.size) {
        const candidateBids = await db.read(db.entities.BidSubmissions)
          .columns('ID', 'posting_ID', 'disposition', 'submissionDateTime')
          .where({ employee_employeeId: userPernr, isDeleted: false });

        const bidByPosting = new Map();
        candidateBids.forEach((bid) => {
          if (!postingIds.has(bid.posting_ID)) return;
          const previous = bidByPosting.get(bid.posting_ID);
          if (!previous || String(bid.submissionDateTime || '') >= String(previous.submissionDateTime || '')) {
            bidByPosting.set(bid.posting_ID, bid);
          }
        });

        rows.forEach((row) => {
          const currentBid = bidByPosting.get(row.ID);
          if (!currentBid) return;
          row.currentUserBidStatus = String(currentBid.disposition || '').toLowerCase() === 'withdrawn' ? 'Withdrawn' : 'Applied';
          row.currentUserBidId = currentBid.ID;
          row.currentUserBidDisposition = currentBid.disposition || '';
        });
      }
    } catch (error) {
      LOG.warn('Current-user Bid indicator unavailable:', error.message);
    }

    // Populate bidCodeNotes from BidCodes.JobVacMsg via requisition.bidCode
    try {
      const { Requisitions, PostingRequisitions, BidCodes } = db.entities;
      const postingIds = rows.map((row) => row.ID).filter(Boolean);
      if (postingIds.length && Requisitions && BidCodes) {
        const reqLinks = await db.read(PostingRequisitions)
          .columns('posting_ID', 'requisition_ID')
          .where({ posting_ID: { in: postingIds }, isDeleted: false });
        const reqIds = [...new Set(reqLinks.map(r => r.requisition_ID).filter(Boolean))];
        const reqRows = reqIds.length
          ? await db.read(Requisitions).columns('ID', 'bidCode').where({ ID: { in: reqIds }, isDeleted: false })
          : [];
        const bidCodeValues = [...new Set(reqRows.map(r => r.bidCode).filter(Boolean))];
        const bidCodeRows = bidCodeValues.length
          ? await db.read(BidCodes).columns('BidCodeId', 'JobVacMsg').where({ BidCodeId: { in: bidCodeValues } })
          : [];
        const notesByBidCode = new Map(bidCodeRows.map(r => [String(r.BidCodeId), r.JobVacMsg || '']));
        const bidCodeByReqId = new Map(reqRows.map(r => [r.ID, r.bidCode || '']));
        const reqIdByPosting = new Map(reqLinks.map(r => [r.posting_ID, r.requisition_ID]));

        rows.forEach((row) => {
          const reqId = reqIdByPosting.get(row.ID);
          const bidCode = reqId && bidCodeByReqId.get(reqId);
          row.bidCodeNotes = bidCode && notesByBidCode.get(String(bidCode)) || '';
        });
      }
    } catch (error) {
      LOG.warn('BidCode notes enrichment unavailable:', error.message);
    }
  });

  // ─── Actions ───────────────────────────────────────────────────────────────
  this.on('canSubmitBid', candidateHandlers.onCanSubmitBid(db));
  this.on('submitBid', candidateHandlers.onSubmitBid(db));
  this.on('withdrawBid', candidateHandlers.onWithdrawBid(db));

  // ─── Media: ResumeAttachments stream upload to OpenText ────────────────────
  
  this.on('PUT', ResumeAttachments, async (req) => {
    const { ID } = req.params[0] || {};
    if (!ID) return req.error(400, 'Attachment ID is required.');

    // Collect the incoming stream into a Buffer
    const chunks = [];
    const stream = req.data.content || req.data;
    if (stream && typeof stream.on === 'function') {
      await new Promise((resolve, reject) => {
        stream.on('data', (chunk) => chunks.push(chunk));
        stream.on('end', resolve);
        stream.on('error', reject);
      });
    } else if (Buffer.isBuffer(stream)) {
      chunks.push(stream);
    } else if (stream) {
      chunks.push(Buffer.from(stream));
    }
    const fileBuffer = Buffer.concat(chunks);

    if (!fileBuffer.length) return req.error(400, 'No file content received.');

    // Read existing attachment metadata from remote DB
    const attachments = await db.read(db.entities.ResumeAttachments).where({ ID }).limit(1);
    const attachment = attachments[0];
    if (!attachment) return req.error(404, 'Resume attachment not found.');

    const contentType = req.headers['content-type'] || attachment.mediaType || 'application/octet-stream';
    const fileName = attachment.fileName || 'resume';

    // Make filename unique for OpenText (avoid duplicates in same folder)
    const ext = fileName.includes('.') ? '.' + fileName.split('.').pop() : '';
    const uniqueFileName = `${ID}${ext}`;

    // Upload to OpenText xECM
    const result = await uploadDocument({
      content: fileBuffer,
      fileName: uniqueFileName,
      mediaType: contentType,
      parentId: process.env.XECM_PARENT_NODE_ID
    });

    if (!result.success) {
      LOG.error('Resume upload to OpenText failed:', result.message);
      return req.error(500, 'Resume upload failed. Please try again.');
    }

    // Update storagePath with the OpenText objectId
    await db.update(db.entities.ResumeAttachments)
      .set({ storagePath: String(result.objectId), mediaType: contentType })
      .where({ ID });

    LOG.info(`Resume uploaded to OpenText: objectId=${result.objectId}, file=${fileName}`);
    return;
  });

  // ─── Bids: enrich with requisitionStatus (Posted/In Progress/Closed) ───────
  this.after('READ', Bids, async (data) => {
    const rows = Array.isArray(data) ? data : data ? [data] : [];
    if (rows.length === 0) return;

    const { PostingRequisitions, Requisitions, Postings } = db.entities;
    const postingIds = [...new Set(rows.map(r => r.posting_ID).filter(Boolean))];
    if (postingIds.length === 0) return;

    const postingRows = await db.read(Postings)
      .columns('ID', 'status', 'endDate', 'postingCloseDateTime')
      .where({ ID: { in: postingIds } });
    const postingById = new Map(postingRows.map(p => [p.ID, p]));

    // A Posting can link to multiple Requisitions. Candidate history derives one
    // business-facing Requisition Status from the linked Requisition lifecycle.
    const prLinks = await db.read(PostingRequisitions)
      .columns('posting_ID', 'requisition_ID')
      .where({ posting_ID: { in: postingIds }, isDeleted: false });
    const reqIdsByPosting = new Map();
    const allReqIds = new Set();
    prLinks.forEach(link => {
      if (!reqIdsByPosting.has(link.posting_ID)) reqIdsByPosting.set(link.posting_ID, []);
      reqIdsByPosting.get(link.posting_ID).push(link.requisition_ID);
      allReqIds.add(link.requisition_ID);
    });

    const reqRows = allReqIds.size > 0
      ? await db.read(Requisitions).columns('ID', 'status').where({ ID: { in: [...allReqIds] } })
      : [];
    const reqById = new Map(reqRows.map(r => [r.ID, r]));
    const today = new Date().toISOString().slice(0, 10);

    rows.forEach(row => {
      const posting = postingById.get(row.posting_ID);
      const requisitions = (reqIdsByPosting.get(row.posting_ID) || []).map(id => reqById.get(id)).filter(Boolean);
      if (requisitions.length === 0) {
        row.requisitionStatus = '';
        return;
      }

      const statuses = requisitions.map(reqRow => String(reqRow.status || '').trim().toLowerCase());
      const hasOpenRequisition = statuses.includes('open');
      const allClosed = statuses.every(status => status === 'closed' || status === 'cancelled');
      const postingStatus = String(posting && posting.status || '').trim().toLowerCase();
      const closeDate = posting && (posting.endDate || posting.postingCloseDateTime);
      const postingExpired = Boolean(closeDate && String(closeDate).slice(0, 10) < today);
      const activePosting = postingStatus === 'active' && !postingExpired;

      if (allClosed) row.requisitionStatus = 'Closed';
      else if (hasOpenRequisition && activePosting) row.requisitionStatus = 'Posted';
      else if (hasOpenRequisition) row.requisitionStatus = 'In Progress';
      else row.requisitionStatus = 'In Progress';
    });

    // Enrich resume.storagePath with a proper download URL for the UI link
    rows.forEach(row => {
      if (row.resume && row.resume.ID) {
        row.resume.storagePath = `ResumeAttachments(${row.resume.ID})/content`;
      }
    });
  });
});

// ─── Helper: extract filter value for currentUserBidStatus from CQN where ───
function extractBidStatusFilterValue(where) {
  if (!Array.isArray(where)) return null;
  for (let i = 0; i < where.length; i++) {
    const token = where[i];
    // Handle nested xpr
    if (token && token.xpr) {
      const nested = extractBidStatusFilterValue(token.xpr);
      if (nested !== null) return nested;
    }
    // Match pattern: { ref: [..., 'currentUserBidStatus'] } operator { val: 'X' }
    if (token && token.ref) {
      const name = token.ref[token.ref.length - 1];
      if (name === 'currentUserBidStatus' && i + 2 < where.length) {
        const rightToken = where[i + 2];
        if (rightToken && rightToken.val !== undefined) return rightToken.val;
      }
    }
    // Handle tolower(currentUserBidStatus) eq 'applied' pattern
    if (token && token.func && JSON.stringify(token.args || []).includes('currentUserBidStatus')) {
      if (i + 2 < where.length && where[i + 2] && where[i + 2].val !== undefined) {
        // Return with proper casing
        const raw = String(where[i + 2].val);
        return raw.charAt(0).toUpperCase() + raw.slice(1);
      }
    }
  }
  return null;
}

// ─── Helper: strip virtual field tokens from CQN where clause ────────────────
function stripVirtualTokens(where) {
  if (!Array.isArray(where)) return where;
  const result = [];
  for (let i = 0; i < where.length; i++) {
    const token = where[i];
    // Handle nested xpr
    if (token && token.xpr) {
      const cleaned = stripVirtualTokens(token.xpr);
      if (cleaned.length) result.push({ ...token, xpr: cleaned });
      continue;
    }
    // Check if this token references a virtual field
    const isVirtual = isVirtualFieldToken(token);
    if (isVirtual) {
      // Skip: token, operator, value (3 tokens for simple predicates)
      i += 2;
      // Also skip surrounding 'and'/'or' connector
      if (result.length && typeof result[result.length - 1] === 'string') {
        result.pop();
      } else if (i + 1 < where.length && typeof where[i + 1] === 'string') {
        i++;
      }
      continue;
    }
    // Check func-based tokens like tolower(currentUserBidStatus)
    if (token && token.func && JSON.stringify(token.args || []).includes('currentUserBidStatus')) {
      i += 2;
      if (result.length && typeof result[result.length - 1] === 'string') {
        result.pop();
      } else if (i + 1 < where.length && typeof where[i + 1] === 'string') {
        i++;
      }
      continue;
    }
    result.push(token);
  }
  return result;
}

function isVirtualFieldToken(token) {
  if (!token || !token.ref) return false;
  const name = token.ref[token.ref.length - 1];
  return VIRTUAL_POSTING_FIELDS.has(name);
}
