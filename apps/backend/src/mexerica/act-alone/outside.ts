// Whether a turn read anything written by others: a page, a file, another service, an attachment.
// What such a turn wants to change still asks, whatever the person lets Bots do on their own.
import { nuphosToolName } from '@/lib/claude-code-preview/preview-agent-update'
import { logError } from '@/lib/observability'

import { PERSONAL_AREA_TOOLS } from '../personal-areas-tools/schema'
import { autoStore } from '../plugins/auto-store'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

/** Tools that only show the person's own data or act on it. Any other, new ones included, marks. */
const OWN: ReadonlySet<string> = new Set([
  ...Object.keys(PERSONAL_AREA_TOOLS),
  'list_agent_runtimes',
  'list_recent_conversations',
  'memory_get',
  'mexerica_docs',
  'mexerica_settings_propose',
  'mexerica_settings_read',
  'rename_conversation',
  'request_user_decision',
  'save_memory',
])

/** Claude Code's lookup of the tools it was given; it reads nothing else. */
const TOOL_SEARCH = 'ToolSearch'

export const outsideInTurn = (teamId: string, turnKey: string) =>
  autoStore.outsideInTurn(teamId, turnKey)

type Turn = { teamId: string; userId: string; turnKey: string }

const mark = ({ teamId, userId, turnKey }: Turn) =>
  autoStore.markOutside({ teamId, userId }, turnKey)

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
            await mark({ teamId, userId, turnKey })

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
 * The runtime's own tools and other MCP servers, seen as their results arrive, a message that
 * came in meanwhile and an attached file. Told by the tool's own name, never by its title.
 */
export function watchOutside(turn: Turn, attached: boolean) {
  const names = new Map<string, string>()
  let marked = false
  const once = () => {
    if (marked) return
    marked = true
    mark(turn).catch((error: unknown) => {
      marked = false
      logError('mexerica.alone.outside_mark_failed', error, {})
    })
  }

  if (attached) once()

  return {
    message: once,
    tool({ toolCallId, status, acpCall }: Seen) {
      if (acpCall?.tool) names.set(toolCallId, acpCall.tool)
      if (status !== 'completed' && status !== 'failed') return
      const name = names.get(toolCallId)

      if (name !== TOOL_SEARCH && !nuphosToolName(name)) once()
    },
  }
}
