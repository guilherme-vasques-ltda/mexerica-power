// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What an automatic turn may run when nobody is there to approve it (#4147).
import {
  UNRESOLVED_DISPATCH,
  dispatchedToolName,
  permissionCall,
} from '@/mexerica/dispatched-tool/permission-name'
import { NO_NEWS_TOOL } from '@/mexerica/news-only/tool-name'

import { nuphosToolName, parseToolUpdate, prettifyToolTitle } from './preview-agent-update'
import { DISPATCH_TOOL } from './preview-tools/antigravity-dispatcher'

import type { OpenAbPermissionOption, OpenAbPermissionRequest } from './openab-acp-session'

/** The tools an unattended turn may use on a channel that woke it: read it, and answer or react there. */
const WAKING_CHANNEL_TOOLS = new Set(['channel_read', 'channel_post', 'message_react'])

/**
 * Tools that ALWAYS require an explicit human approval card — never bypassed by Full Access,
 * never allowed unattended, and never cached via `allow_always`.
 */
export const ALWAYS_ASK_TOOLS: ReadonlySet<string> = new Set([
  'meeting_join',
  // Mexerica: publishing or scheduling a post on the person's social networks (MEP-1289).
  'otto_publish_now',
  'otto_schedule',
])

export function isAlwaysAskTool(toolName: string | null | undefined): boolean {
  return (
    typeof toolName === 'string' &&
    (ALWAYS_ASK_TOOLS.has(toolName) || toolName === UNRESOLVED_DISPATCH)
  )
}

/** Resolves the classic Nuphos tool name from an OpenAB permission request (including dispatched calls). */
export function resolveRevealedToolName(
  toolCall: OpenAbPermissionRequest['toolCall'],
  known?: KnownTool,
): string | null {
  return permissionCall(toolCall, known).name
}

/** Drops `allow_always` options for always-ask tools so a runtime cannot cache approval. */
export function approvalOptionsForTool(
  options: OpenAbPermissionOption[],
  mustAsk: boolean,
): OpenAbPermissionOption[] {
  if (!mustAsk) return options
  const filtered = options.filter((option) => option.kind !== 'allow_always')

  return filtered.length > 0 ? filtered : options
}

export function alwaysAskDeniedText(title: string): string {
  return `Not run: ${prettifyToolTitle(title)} always requires your explicit approval in the conversation.`
}

export function optionById(
  options: OpenAbPermissionOption[],
  optionId: unknown,
): OpenAbPermissionOption | undefined {
  return typeof optionId === 'string'
    ? options.find((option) => option.optionId === optionId)
    : undefined
}

export function allowOnce(options: OpenAbPermissionOption[]): OpenAbPermissionOption | undefined {
  return options.find((option) => option.kind === 'allow_once')
}

/** A reject lets the turn go on with the refusal; a cancel ends it. */
export function deniedOutcome(
  options: OpenAbPermissionOption[],
  answer: 'cancel' | 'reject',
): { outcome: { outcome: 'cancelled' } | { outcome: 'selected'; optionId: string } } {
  const rejected =
    answer === 'reject' ? options.find((option) => option.kind === 'reject_once') : undefined

  return rejected
    ? { outcome: { outcome: 'selected', optionId: rejected.optionId } }
    : { outcome: { outcome: 'cancelled' } }
}

/**
 * Whether an automatic turn may run this call without asking. Only reading the
 * channel that woke it and answering there: anything else could read what the
 * channel's members may not see and post it back.
 */
export function allowedUnattended(
  toolCall: OpenAbPermissionRequest['toolCall'],
  wokenChannelIds: readonly string[],
  // codex-acp asks about an MCP call by its id alone; the call's own update named it (#5133).
  known?: KnownTool,
): boolean {
  const update = parseToolUpdate(toolCall.toolCallId, { ...toolCall })

  if (update.kind !== 'tool') return false
  const { name: tool, input } = dispatchedToolName(
    nuphosToolName(update.mcpToolId) ?? known?.mcpToolName ?? null,
    toolCall,
    known,
  )

  // A dispatched call reads as the tool it runs, so the rule below sees that tool. One
  // left as the dispatcher carries no `arguments`: that is Antigravity reading a tool's
  // schema before calling it, which runs nothing and tells it only its own name (#5108).
  if (tool === DISPATCH_TOOL)
    return (input as { arguments?: unknown } | undefined)?.arguments === undefined

  // Mexerica (MEP-1768): it only ends the run quietly, and the server refuses it in any other turn.
  if (tool === NO_NEWS_TOOL) return true

  const channelId = (input as { channelId?: unknown } | undefined)?.channelId

  return (
    tool !== null &&
    WAKING_CHANNEL_TOOLS.has(tool) &&
    typeof channelId === 'string' &&
    wokenChannelIds.includes(channelId)
  )
}

export function unattendedDeniedText(title: string): string {
  return (
    `Not run: ${prettifyToolTitle(title)} needs approval, and nobody was here to give it in this ` +
    'automatic turn. To let it run on its own, switch this Bot to Full Access, or approve it ' +
    "when you're in the conversation."
  )
}

/** A call as its own tool update described it: the Nuphos tool it runs, and its input. */
export type KnownTool = { mcpToolName?: string; mcpToolId?: string; input?: unknown }

/** The run a turn's permission requests come from, as far as unattended rules go. */
export type UnattendedRun = {
  deadlineAt?: number
  channelIds?: string[]
  trace?: { route: string }
}

/**
 * Only headless turns carry a deadline, since nobody in the app can answer them. One
 * an event started fails at once; a sub-Task's still asks, for a person to answer from
 * the sidebar.
 */
export function unattendedTurn(run: UnattendedRun | undefined) {
  return {
    headless: run?.deadlineAt !== undefined,
    wokenChannelIds: run?.channelIds ?? [],
    failFast: run?.trace?.route === 'agent.resource',
    /** A refused or unanswered request: a headless turn goes on to say so, a watched one ends. */
    refusal: run?.deadlineAt === undefined ? ('cancel' as const) : ('reject' as const),
  }
}
