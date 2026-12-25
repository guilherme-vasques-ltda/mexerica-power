// Whether a turn read anything written by others: a page, a file, another service, an attachment.
// What such a turn wants to change still asks, whatever the person lets Bots do on their own.
import { nuphosToolName } from '@/lib/claude-code-preview/preview-agent-update'
import { logError } from '@/lib/observability'

import { personalLookup } from '../berga/memory'
import { PERSONAL_AREA_TOOLS } from '../personal-areas-tools/schema'
import { autoStore } from '../plugins/auto-store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

/** Tools that only show the person's own data or act on it. Any other, new ones included, marks. */
const OWN: ReadonlySet<string> = new Set([
  ...Object.keys(PERSONAL_AREA_TOOLS),
  'loop_schedule',
  'loop_list',
  'list_agent_runtimes',
  'mexerica_docs',
  'mexerica_settings_propose',
  'mexerica_settings_read',
  'rename_conversation',
  'request_user_decision',
  'save_memory',
])

/** Tools that also reach what teammates wrote: own only when the call keeps to the person. */
const OWN_WHEN: Record<string, (args: Record<string, unknown>) => boolean> = {
  list_recent_conversations: ({ scope, children }) =>
    children === true || scope === undefined || scope === 'mine',
  memory_get: personalLookup,
}

/** Claude Code's lookup of the tools it was given; it reads nothing else. */
const TOOL_SEARCH = 'ToolSearch'

export const outsideInTurn = (teamId: string, turnKey: string) =>
  autoStore.outsideInTurn(teamId, turnKey)

type Turn = { teamId: string; userId: string; turnKey: string }

const mark = ({ teamId, userId, turnKey }: Turn) =>
  autoStore.markOutside({ teamId, userId }, turnKey)

/** MEP-2052: what a turn read before a restart is unknown, so what it changes after it asks first. */
export async function markResumedTurn(
  handoff: { teamId: string; ownerUserId: string; turnKey?: string },
  conversation: Pick<AgentConversation, 'claudeCodePreviewContext'>,
) {
  const { teamId, ownerUserId: userId, turnKey } = handoff

  if (turnKey && conversation.claudeCodePreviewContext?.actionUndo)
    await mark({ teamId, userId, turnKey })
}

/** Mexerica's own tools: the mark is written before the tool runs, or the tool does not run. */
export function markOutsideTools(
  modules: PreviewToolModule[],
  { teamId, userId, turnKey, actionUndo }: PreviewToolContext,
): PreviewToolModule[] {
  // Without an app that can undo, nothing is done alone and nothing needs the mark.
  if (!turnKey || !actionUndo) return modules
  const wrap = ([name, handler]: [string, ToolHandler]): [string, ToolHandler] =>
    OWN.has(name)
      ? [name, handler]
      : [
          name,
          async (args) => {
            if (!OWN_WHEN[name]?.(args)) await mark({ teamId, userId, turnKey })

            return handler(args)
          },
        ]

  return modules.map((module) => ({
    definitions: module.definitions,
    handlers: (ctx) => Object.fromEntries(Object.entries(module.handlers(ctx)).map(wrap)),
  }))
}

type Seen = { toolCallId: string; status: string; acpCall?: { tool?: string } }

/**
 * The runtime's own tools and other MCP servers, a message that came in meanwhile, and what the
 * turn started with besides the person's words: a file, a message that waited in the queue, the
 * page open in the browser panel, or a turn it goes on from. Told by the tool's own name, never by its title.
 */
export function watchOutside(turn: Turn, startedWithMore: boolean) {
  const names = new Map<string, string>()
  let marked = false
  const once = async () => {
    if (marked) return
    marked = true
    await mark(turn).catch((error: unknown) => {
      marked = false
      logError('mexerica.alone.outside_mark_failed', error, {})
    })
  }

  return {
    /** Awaited before the model answers, so what the turn started with is on record by then. */
    started: startedWithMore ? once() : undefined,
    message: () => void once(),
    tool({ toolCallId, status, acpCall }: Seen) {
      if (acpCall?.tool) names.set(toolCallId, acpCall.tool)
      const name = names.get(toolCallId)

      // Marked as soon as the tool is known. One that never says its name, such as a Codex command,
      // counts from the moment it runs: the model may read its output before it ends.
      if (!name && (!status || status === 'pending')) return
      if (name !== TOOL_SEARCH && !nuphosToolName(name)) void once()
    },
  }
}
