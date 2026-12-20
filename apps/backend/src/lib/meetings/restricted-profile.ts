import { getConversationBySessionId } from '@/lib/agent/db'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'

/**
 * Tools permitted inside a live meeting's restricted Task profile without an explicit owner
 * approval card: meeting controls, transcript reading, human decision requests, and public web
 * search. Everything else (emails, private Drive/files, CRM, memory, shell, browser, plugins)
 * requires an owner approval card in the app because participant names in a call can be spoofed.
 */
export const MEETING_RESTRICTED_SAFE_TOOLS: ReadonlySet<string> = new Set([
  'meeting_chat',
  'meeting_speak',
  'meeting_leave',
  'meeting_transcript_read',
  'request_user_decision',
  'web_search',
  'WebSearch',
  'WebFetch',
  DISPATCH_TOOL,
])

export function isMeetingSafeTool(toolName: string | null | undefined): boolean {
  return typeof toolName === 'string' && MEETING_RESTRICTED_SAFE_TOOLS.has(toolName)
}

/** True when `conversationId` is an active (unended) meeting Task. */
export async function isActiveMeetingTask(conversationId: string): Promise<boolean> {
  try {
    const conversation = await getConversationBySessionId(conversationId)

    return Boolean(conversation?.meeting && !conversation.meeting.endedAt)
  } catch {
    return false
  }
}

/**
 * True when a tool call inside an active meeting Task accesses private/external resources beyond
 * the restricted call profile (brief + transcript + public web) and therefore MUST require an
 * explicit owner approval card (never bypassed by Full Access or cached with `allow_always`).
 */
export async function requiresOwnerApprovalInMeeting(
  conversationId: string,
  toolName: string | null | undefined,
): Promise<boolean> {
  if (isMeetingSafeTool(toolName)) return false

  return isActiveMeetingTask(conversationId)
}
