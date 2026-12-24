// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isDeepStrictEqual } from 'node:util'

import { agentConversations } from '@/lib/agent/db/shared'
import { liveChannels } from '@/lib/agent/live-channels'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'

import { bergaRenamesAlone, RENAME_TOOL } from '../act-alone/rename'
import { taskEditsAlone } from '../act-alone/task-edit'

import { readWaitId } from './autonomy-read-click'
import { ownerTool, readArguments } from './autonomy-tools'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { KnownTool, UnattendedRun } from '@/lib/claude-code-preview/unattended-permission'

type ReadTurn = {
  teamId: string
  sessionId: string
  userId: string
  turnKey: string
  execution: string
  messageId: string
  privateRun: () => Promise<boolean>
  /**
   * Codex only: the other Mexerica calls of this turn still waiting on a result, or undefined when
   * the call asked about is not waiting on one.
   */
  otherOpenCalls?: (toolCallId: string) => KnownTool[] | undefined
}

export type Permission = {
  conversationId: string
  conversationOwnerUserId?: string
  userId: string
  request: OpenAbPermissionRequest
  knownTool?: KnownTool
  run?: UnattendedRun
  signal?: AbortSignal
}

/** Reading, adding to and editing the person's own My tasks; nothing here deletes (MEP-1983). */
const TASK_TOOLS = ['personal_tasks_list', 'personal_task_create', 'personal_task_update'] as const
const EDIT_TOOL = 'personal_task_update'

/** What skips the card on Codex: reads of what the person already sees, and their own tasks (MEP-1982). */
const CODEX_ALONE: ReadonlySet<string> = new Set([
  ...TASK_TOOLS,
  'berga_overview',
  'berga_directory',
  'berga_tower',
  'berga_bots',
  'list_agent_runtimes',
])

function codexCall(call: KnownTool) {
  const { mcpToolName: name = '', mcpToolId, input } = call
  const tool = mcpToolId === `mcp__nuphos-tools__${name}` ? ownerTool(mcpToolId) : undefined

  if (!tool || !CODEX_ALONE.has(tool) || 'parentToolUseId' in call || 'subagent' in call) return

  return readArguments(tool, input)
}

/**
 * codex-acp names a call in its own update and then asks by id alone, matching the id to the last
 * call started on that server. With another call open the id may be the wrong one, so every open
 * call must skip the card too, or the person is asked. An edit skips it only in some turns, so
 * another one still open counts as asking.
 */
function codexTool(
  { request, knownTool }: Permission,
  otherOpenCalls: NonNullable<ReadTurn['otherOpenCalls']>,
) {
  if (!request.mcpApproval || !knownTool) return

  const others = otherOpenCalls(request.toolCall.toolCallId)?.map(codexCall)

  return others?.every((tool) => tool && tool !== EDIT_TOOL) ? codexCall(knownTool) : undefined
}

const DISPATCHER = `mcp__nuphos-tools__${DISPATCH_TOOL}`

/**
 * A My tasks call Claude makes through Mexerica's own dispatcher, where Berga finds these tools.
 * The dispatcher runs exactly the tool and arguments named here; any other shape still asks.
 */
function dispatchedTask({ request, knownTool }: Permission) {
  const { name, title, rawInput } = request.toolCall

  if (!request.rootTool || name !== DISPATCHER || title !== name) return
  const { tool: inner, arguments: input, ...rest } = (rawInput ?? {}) as Record<string, unknown>
  const tool = TASK_TOOLS.find((each) => each === inner)

  if (!tool || Object.keys(rest).length > 0) return
  if (knownTool) {
    const resolved = knownTool.mcpToolName === tool
    const same = isDeepStrictEqual(knownTool.input, resolved ? input : rawInput)

    if (
      (!resolved && knownTool.mcpToolName !== DISPATCH_TOOL) ||
      (knownTool.input !== undefined && !same) ||
      'parentToolUseId' in knownTool ||
      'subagent' in knownTool
    )
      return
  }

  return readArguments(tool, input)
}

function readTool({ request, knownTool }: Permission) {
  const { name, rawInput } = request.toolCall
  const tool = name && ownerTool(name)

  return tool && identified({ request, knownTool }, tool)
    ? readArguments(tool, rawInput)
    : undefined
}

/** Whether the request is the agent's own call of this Mexerica tool, not a subagent's or a lookalike. */
export function identified(
  { request, knownTool }: Pick<Permission, 'request' | 'knownTool'>,
  tool: string,
) {
  const { name, title, rawInput } = request.toolCall

  // Only Claude's structured SDK name identifies a tool. A shell description
  // can set the same title. Codex asks by id alone and dispatchers wrap calls.
  if (!request.rootTool || name !== `mcp__nuphos-tools__${tool}` || title !== name) return false

  return !(
    knownTool &&
    (knownTool.mcpToolName !== tool ||
      (knownTool.input !== undefined && !isDeepStrictEqual(knownTool.input, rawInput)) ||
      'parentToolUseId' in knownTool ||
      'subagent' in knownTool)
  )
}

export function unambiguousOnce({ options }: OpenAbPermissionRequest, id = 'allow-once') {
  const once = options.filter((option) => option.kind === 'allow_once')

  return (
    once.length === 1 &&
    once[0]?.optionId === id &&
    new Set(options.map((option) => option.optionId)).size === options.length
  )
}

async function current(turn: ReadTurn, runtimeSessionId: string) {
  const { sessionId, userId, teamId, turnKey, messageId } = turn
  const row = await agentConversations().findOne(
    {
      sessionId,
      userId,
      teamId,
      'claudeCodePreview.openabSessionId': runtimeSessionId,
      'claudeCodePreviewContext.activeTurnOrigin': 'user',
      'claudeCodePreviewContext.activeTurnKey': turnKey,
      'claudeCodePreviewContext.ownerRequestId': messageId,
      'claudeCodePreviewContext.activeScheduledTriggerId': { $exists: false },
      generalAccess: 'none',
      'participantIds.0': { $exists: false },
      public: { $ne: true },
    },
    { projection: { _id: 1 } },
  )

  return Boolean(row) && (await turn.privateRun())
}

function sameOwnerTurn(
  turn: ReadTurn,
  { run, userId, conversationOwnerUserId, conversationId }: Permission,
) {
  return (
    run?.trace?.route === '/agent/chat' &&
    run.deadlineAt === undefined &&
    !run.channelIds?.length &&
    userId === turn.userId &&
    conversationOwnerUserId === turn.userId &&
    conversationId === turn.sessionId
  )
}

export function readPermissions(
  turn: ReadTurn,
  renamesAlone = bergaRenamesAlone,
  editsAlone = taskEditsAlone,
) {
  const seen = new Set<string>()

  return async (args: Permission, pending: () => Promise<boolean>) => {
    const { request, signal } = args
    const ref = request.toolCall.toolCallId

    if (seen.has(ref)) return
    seen.add(ref)
    if (
      !sameOwnerTurn(turn, args) ||
      !request.sessionId ||
      signal?.aborted ||
      !unambiguousOnce(request, turn.otherOpenCalls ? 'allow_once' : undefined)
    )
      return
    const tool = turn.otherOpenCalls
      ? codexTool(args, turn.otherOpenCalls)
      : (readTool(args) ?? dispatchedTask(args))

    if (!tool || !(await current(turn, request.sessionId)) || (await pending()) || signal?.aborted)
      return
    if (tool === RENAME_TOOL && !(await renamesAlone(turn))) return
    if (tool === EDIT_TOOL && !(await editsAlone(turn))) return

    // Reading what the person already sees, or adding to their own lists, never waits for a card.
    return {
      allowed: true,
      waitId: readWaitId(),
      observe: (_payload: Record<string, unknown>, _bypass: () => Promise<boolean>) =>
        Promise.resolve(),
    }
  }
}

export type ReadPermissions = (
  args: Permission,
  pending: () => Promise<boolean>,
) => Promise<
  | {
      allowed: boolean
      waitId: string
      /** What the card shows beside the call itself. */
      shown?: { planStatus: unknown }
      observe: (payload: Record<string, unknown>, bypass: () => Promise<boolean>) => Promise<void>
    }
  | undefined
>

export async function privateRun(run: {
  userId: string
  streamId: string
  channelIds?: string[]
  channelWoken?: boolean
  runtimeOwned?: boolean
  deadlineAt?: number
}) {
  if (
    run.channelWoken ||
    run.runtimeOwned ||
    run.deadlineAt !== undefined ||
    run.channelIds?.length
  )
    return false

  return (await liveChannels(run.userId, run))?.length === 0
}
