'use strict';

/**
 * Document Store — OpenText xECM Content Server integration via BTP Destination.
 *
 * Authenticates via OTCSTicket (POST /cs/cs/api/v1/auth) and uses the ticket
 * for subsequent document operations (list, download, upload).
 *
 * Uses @sap-cloud-sdk/http-client with a BTP destination for connectivity.
 *
 * In production, username/password are stored in the BTP destination's
 * additional properties (XECM_USERNAME, XECM_PASSWORD) and retrieved
 * at runtime via the Destination Service.
 *
 * Environment variables:
 *   XECM_PARENT_NODE_ID - Root attachments folder node ID (required)
 *   DEST_OPENTEXT       - Override destination name (optional)
 */

const { executeHttpRequest } = require('@sap-cloud-sdk/http-client');
const { getDestination: sdkGetDestination } = require('@sap-cloud-sdk/connectivity');

const LOG_PREFIX = '[DocumentStore]';

// ─── Configuration ───────────────────────────────────────────────────────────

const DESTINATION_NAME = process.env.DEST_OPENTEXT || 'capm-xecm-api';

function getConfig() {
  const parentNodeId = process.env.XECM_PARENT_NODE_ID;

  if (!parentNodeId) {
    throw new Error(
      `${LOG_PREFIX} Missing xECM configuration. Ensure XECM_PARENT_NODE_ID is set.`
    );
  }

  return { parentNodeId };
}

/**
 * Resolves the destination for executeHttpRequest.
 * Always uses the BTP Destination service by name (DEST_OPENTEXT).
 * For local testing, bind the destination via `cds bind` (hybrid profile).
 */
function getDestination() {
  return { destinationName: DESTINATION_NAME };
}

// ─── Authentication ──────────────────────────────────────────────────────────

/**
 * Authenticates against Content Server and returns an OTCSTicket.
 *
 * POST /cs/cs/api/v1/auth
 * Body: username & password (form-encoded)
 *
 * Credentials are resolved from the BTP Destination properties
 * (User/Password or XECM_USERNAME/XECM_PASSWORD). For local testing,
 * bind the destination via `cds bind` (hybrid profile).
 *
 * @returns {Promise<string>} OTCSTicket for subsequent API calls
 */
async function authenticate() {
  let username;
  let password;

  try {
    const resolvedDest = await sdkGetDestination({ destinationName: DESTINATION_NAME });
    if (resolvedDest) {
      const props = resolvedDest.originalProperties || resolvedDest;
      username = props.User || props['XECM_USERNAME'] || (resolvedDest.authentication === 'BasicAuthentication' ? resolvedDest.username : '');
      password = props.Password || props['XECM_PASSWORD'] || (resolvedDest.authentication === 'BasicAuthentication' ? resolvedDest.password : '');
    }
  } catch (destError) {
    console.warn(`${LOG_PREFIX} Could not resolve destination credentials:`, destError.message);
  }

  if (!username || !password) {
    throw new Error(`${LOG_PREFIX} Missing xECM username/password. Configure the '${DESTINATION_NAME}' BTP destination (User/Password or XECM_USERNAME/XECM_PASSWORD), or bind it locally via 'cds bind'.`);
  }

  const dest = getDestination();
  console.log(`${LOG_PREFIX} Authenticating to:`, JSON.stringify(dest), 'user:', username);

  try {
    const response = await executeHttpRequest(dest, {
      method: 'POST',
      url: '/cs/cs/api/v1/auth',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      data: new URLSearchParams({ username, password }).toString(),
      fetchCsrfToken: false
    });

    const ticket = response.data?.ticket;

    if (!ticket) {
      console.error(`${LOG_PREFIX} Auth response (no ticket):`, JSON.stringify(response.data));
      throw new Error(`${LOG_PREFIX} Authentication response missing ticket.`);
    }

    console.log(`${LOG_PREFIX} Authenticated successfully.`);
    return ticket;
  } catch (error) {
    console.error(`${LOG_PREFIX} Authentication failed:`, error.message);
    if (error.response) {
      console.error(`${LOG_PREFIX} Status:`, error.response.status, 'URL:', error.config?.url || error.request?.path);
      console.error(`${LOG_PREFIX} Response data:`, JSON.stringify(error.response.data).slice(0, 500));
    }
    throw error;
  }
}

// ─── List Documents ──────────────────────────────────────────────────────────

/**
 * Lists documents in a given folder (defaults to XECM_PARENT_NODE_ID).
 *
 * GET /cs/cs/api/v2/nodes/{folder_id}/nodes?where_type=144
 *
 * @param {object} [options]
 * @param {string|number} [options.folderId] - Folder node ID (defaults to XECM_PARENT_NODE_ID)
 * @param {number} [options.limit=200] - Page size
 * @param {string} [options.fields] - Comma-separated fields to return
 * @returns {Promise<{success: boolean, documents?: Array, message?: string}>}
 */
async function listDocuments(options = {}) {
  const { parentNodeId } = getConfig();
  const folderId = options.folderId || parentNodeId;
  const limit = options.limit || 200;

  try {
    const ticket = await authenticate();
    const dest = getDestination();

    const params = { where_type: 144, limit };
    if (options.fields) {
      params.fields = options.fields;
    }

    const response = await executeHttpRequest(dest, {
      method: 'GET',
      url: `/cs/cs/api/v2/nodes/${folderId}/nodes`,
      headers: { OTCSTicket: ticket },
      params,
      fetchCsrfToken: false
    });

    const documents = response.data?.results || [];

    console.log(`${LOG_PREFIX} Listed ${documents.length} document(s) in folder ${folderId}.`);
    return { success: true, documents };
  } catch (error) {
    console.error(`${LOG_PREFIX} listDocuments error:`, error.message);
    return { success: false, message: error.message };
  }
}

// ─── Download Document ───────────────────────────────────────────────────────

/**
 * Downloads document content by node ID.
 *
 * GET /cs/cs/api/v1/nodes/{document_id}/content
 *
 * @param {string|number} documentId - Document node ID
 * @returns {Promise<{success: boolean, content?: Buffer, contentType?: string, message?: string}>}
 */
async function downloadDocument(documentId) {
  getConfig(); // validate env

  if (!documentId) {
    return { success: false, message: 'documentId is required.' };
  }

  try {
    const ticket = await authenticate();
    const dest = getDestination();

    const response = await executeHttpRequest(dest, {
      method: 'GET',
      url: `/cs/cs/api/v1/nodes/${documentId}/content`,
      headers: { OTCSTicket: ticket },
      responseType: 'arraybuffer',
      fetchCsrfToken: false
    });

    const contentType = response.headers?.['content-type'] || 'application/octet-stream';
    const content = Buffer.from(response.data);

    console.log(`${LOG_PREFIX} Downloaded document ${documentId} (${content.length} bytes).`);
    return { success: true, content, contentType };
  } catch (error) {
    console.error(`${LOG_PREFIX} downloadDocument error:`, error.message);
    return { success: false, message: error.message };
  }
}

// ─── Upload Document ─────────────────────────────────────────────────────────

/**
 * Uploads a document to OpenText Content Server.
 *
 * POST /cs/cs/api/v2/nodes
 * Body: multipart/form-data with type, name, parent_id, file
 *
 * @param {object} params
 * @param {Buffer} params.content - File content
 * @param {string} params.fileName - Original file name (e.g. abc.pdf)
 * @param {string} params.mediaType - MIME type (e.g. application/pdf)
 * @param {string|number} [params.parentId] - Parent folder node ID (defaults to XECM_PARENT_NODE_ID)
 * @returns {Promise<{success: boolean, objectId?: number, name?: string, message?: string}>}
 */
async function uploadDocument(params) {
  const { parentNodeId } = getConfig();
  const parentId = params.parentId || parentNodeId;

  if (!params.content || !params.fileName) {
    return { success: false, message: 'content and fileName are required.' };
  }

  try {
    const ticket = await authenticate();
    const dest = getDestination();

    console.log(`${LOG_PREFIX} Uploading "${params.fileName}" (${params.content.length} bytes) to parent_id=${parentId}`);

    // Build multipart form data
    const FormData = require('form-data');
    const formData = new FormData();
    formData.append('type', '144');
    formData.append('name', params.fileName);
    formData.append('parent_id', String(parentId));
    formData.append('file', params.content, {
      filename: params.fileName,
      contentType: params.mediaType || 'application/octet-stream'
    });

    const response = await executeHttpRequest(dest, {
      method: 'POST',
      url: '/cs/cs/api/v2/nodes',
      headers: {
        OTCSTicket: ticket,
        ...formData.getHeaders()
      },
      data: formData,
      fetchCsrfToken: false
    });

    const objectId = response.data?.results?.data?.properties?.id || response.data?.id;
    const name = response.data?.results?.data?.properties?.name || params.fileName;

    console.log(`${LOG_PREFIX} Uploaded "${name}" → objectId: ${objectId}`);
    return { success: true, objectId, name };
  } catch (error) {
    console.error(`${LOG_PREFIX} uploadDocument error:`, error.message);
    if (error.response) {
      console.error(`${LOG_PREFIX} Upload status:`, error.response.status, 'URL:', error.config?.url || '');
      console.error(`${LOG_PREFIX} Upload response:`, JSON.stringify(error.response.data).slice(0, 500));
    }
    return { success: false, message: error.message };
  }
}

// ─── Delete Document ─────────────────────────────────────────────────────────

/**
 * Deletes a document from OpenText by node ID.
 *
 * DELETE /cs/cs/api/v1/nodes/{document_id}
 *
 * @param {string|number} documentId - Document node ID
 * @returns {Promise<{success: boolean, message?: string}>}
 */
async function deleteDocument(documentId) {
  getConfig(); // validate env

  if (!documentId) {
    return { success: false, message: 'documentId is required.' };
  }

  try {
    const ticket = await authenticate();
    const dest = getDestination();

    await executeHttpRequest(dest, {
      method: 'DELETE',
      url: `/cs/cs/api/v1/nodes/${documentId}`,
      headers: { OTCSTicket: ticket },
      fetchCsrfToken: false
    });

    console.log(`${LOG_PREFIX} Deleted document ${documentId}.`);
    return { success: true, message: `Document ${documentId} deleted.` };
  } catch (error) {
    console.error(`${LOG_PREFIX} deleteDocument error:`, error.message);
    return { success: false, message: error.message };
  }
}

module.exports = {
  authenticate,
  listDocuments,
  downloadDocument,
  uploadDocument,
  deleteDocument
};
