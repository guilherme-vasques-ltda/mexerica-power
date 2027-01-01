// While a request waits for its plan to be approved, its Agent only reads. This is an allow-list:
// a tool added to the product later stays out of the plan until it is listed here.
import { nuphosToolName, parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { dispatchedToolName } from '@/mexerica/dispatched-tool/permission-name'
import { isToolSearch } from '@/mexerica/dispatched-tool/title-words'

import { planFirstOf } from './state'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'
import type { PlanFirst } from './state'

export const PLAN_FIRST_REFUSAL =
  'Not run: the person asked to see the plan first. Only read, then write the plan. Nothing can change until they approve it.'

export const PLAN_FIRST_TOOLS: ReadonlySet<string> = new Set([
  'memory_get',
  'skill_list',
  'list_tasks',
  'list_recent_conversations',
  'read_conversation',
  'list_session_resources',
  'team_directory',
  'channel_read',
  'wiki_search',
  'wiki_read',
  'bot_documents_list',
  'bot_documents_read',
])

/** Only an approval opens the lock: an abandoned plan stays closed. */
export const planLocks = (plan: PlanFirst | undefined): boolean =>
  plan !== undefined && plan.stage !== 'approved'

export async function inPlanFirst(sessionId: string, read = planFirstOf): Promise<boolean> {
  return planLocks(await read(sessionId))
}

/** Asked before any bypass, so Full Access does not open it. True means refuse. */
export async function refusePlanExecution(
  sessionId: string,
  call: OpenAbPermissionRequest['toolCall'],
  known?: KnownTool,
  read = planFirstOf,
): Promise<boolean> {
  if (!(await inPlanFirst(sessionId, read).catch(() => true))) return false
  if (isToolSearch(call)) return false
  const update = parseToolUpdate(call.toolCallId, { ...call })
  const name = update.kind === 'tool' ? nuphosToolName(update.mcpToolId) : null
  const tool = dispatchedToolName(name ?? known?.mcpToolName ?? null, call, known).name ?? ''

  return !PLAN_FIRST_TOOLS.has(tool)
}
