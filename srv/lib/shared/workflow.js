'use strict';

const { executeHttpRequest } = require('@sap-cloud-sdk/http-client');
const { resilience, retry, timeout } = require('@sap-cloud-sdk/resilience');

const WORKFLOW_DESTINATION = process.env.DEST_WORKFLOW || 'sap_process_automation_service';
const WORKFLOW_ENDPOINT = '/workflow/rest/v1/workflow-instances';
const WORKFLOW_DEFINITION_ID = 'us11.pge-workstream-dev-e61dbbdd-e7.htre0006bidconnectrequistionapproval.htre0006bidconnectrequistionApproval';

const TIMEOUT_MS = 15000;
const RETRY_OPTIONS = { maxRetries: 3, delay: 1000, backoffFactor: 2 };

/**
 * Triggers SBPA workflow for requisition approval.
 * Includes retry (3 attempts with exponential backoff) and timeout (15s).
 *
 * @param {object} params
 * @param {string} params.requisitionId - The requisition UUID
 * @param {string} params.requisitionNumber - Human-readable ID (e.g. REQ-2026-001)
 * @param {string} params.submittedBy - User who submitted
 * @param {string} params.hiringLeader - Hiring leader employee ID
 * @returns {Promise<{success: boolean, workflowInstanceId?: string, message?: string}>}
 */
async function triggerApprovalWorkflow(params) {
  
  try {
   const payload = {
    definitionId: WORKFLOW_DEFINITION_ID,
    context: {
      input: {
        requisitionId: params.requisitionId,
        approvers: params.approvers, // should be from parama
        submittedBy: params.submittedBy
      }
    }
  };
    const response = await executeHttpRequest(
      { destinationName: WORKFLOW_DESTINATION },
      {
        method: 'POST',
        url: WORKFLOW_ENDPOINT,
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': 'no-csrf' },
        data: payload,
        fetchCsrfToken: false
      },
      { middleware: [resilience(retry(RETRY_OPTIONS), timeout(TIMEOUT_MS))] }
    );
    
   
    const instanceId = response.data && response.data.id;
    console.log('[Workflow] Approval workflow triggered:', instanceId);
    return { success: true, workflowInstanceId: instanceId };
  } catch (error) {
    console.error('[Workflow] Failed to trigger approval workflow after retries:', error.message);
    return { success: false, workflowInstanceId: null, message: error.message };
  }
}

module.exports = { triggerApprovalWorkflow };
