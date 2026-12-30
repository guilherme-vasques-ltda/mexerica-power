import { callJson } from '../agent/http.ts'

import type {
  ApprovalSourceMessage,
  ApprovalSourceRequest,
} from '../../shared/mexerica/approval-source.ts'

export function readApprovalSource(
  _event: unknown,
  { teamId, sessionId, waitId, toolCallId }: ApprovalSourceRequest,
): Promise<ApprovalSourceMessage> {
  const query = new URLSearchParams({ teamId, toolCallId })

  return callJson(
    'GET',
    `/agent/conversations/${encodeURIComponent(sessionId)}/tool-approvals/${encodeURIComponent(waitId)}/source?${query}`,
  )
}
