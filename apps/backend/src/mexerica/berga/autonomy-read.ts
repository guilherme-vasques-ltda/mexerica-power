// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isDeepStrictEqual } from 'node:util'

import { agentConversations } from '@/lib/agent/db/shared'
import { liveChannels } from '@/lib/agent/live-channels'

import { readWaitId, verifiedClick } from './autonomy-read-click'

import type { BergaRead } from './autonomy'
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
}

type Permission = {
  conversationId: string
  conversationOwnerUserId?: string
  userId: string
  request: OpenAbPermissionRequest
  knownTool?: KnownTool
  run?: UnattendedRun
  signal?: AbortSignal
}

const tools = new Map<string, BergaRead['tool']>([
  ['mcp__nuphos-tools__berga_overview', 'berga_overview'],
  ['mcp__nuphos-tools__berga_directory', 'berga_directory'],
  ['mcp__nuphos-tools__list_agent_runtimes', 'list_agent_runtimes'],
])

function readTool({ request, knownTool }: Permission) {
  const { name, title, rawInput } = request.toolCall
  const tool = name && tools.get(name)

  // Only Claude's structured SDK name identifies a tool. A shell description
  // can set the same title. Codex asks by id alone and dispatchers wrap calls.
  if (!request.rootTool || !tool || title !== name) return
  if (
    knownTool &&
    (knownTool.mcpToolName !== tool ||
      (knownTool.input !== undefined && !isDeepStrictEqual(knownTool.input, rawInput)) ||
      'parentToolUseId' in knownTool ||
      'subagent' in knownTool)
  )
    return

  return readArguments(tool, rawInput)
}

function readArguments(tool: BergaRead['tool'], rawInput: unknown) {
  if (
    !rawInput ||
    typeof rawInput !== 'object' ||
    Object.getPrototypeOf(rawInput) !== Object.prototype
  )
    return
  const keys = Object.keys(rawInput)

  if (!keys.length) return tool
  // The thread module requires a display label. It never reaches listThreadRuntimes.
  if (tool !== 'list_agent_runtimes' || keys.length !== 1 || !('label' in rawInput)) return
  const { label } = rawInput

  if (
    typeof label === 'string' &&
    label.trim() &&
    label.length <= 200 &&
    !/[\p{Cc}\p{Cf}]/u.test(label)
  )
    return tool
}

function unambiguousOnce({ options }: OpenAbPermissionRequest) {
  const once = options.filter((option) => option.kind === 'allow_once')

  return (
    once.length === 1 &&
    once[0]?.optionId === 'allow-once' &&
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

const defaults = {
  use: async (input: BergaRead, eventId: string) =>
    (await import('./autonomy')).useAutonomy(input, eventId),
  learn: async (input: BergaRead, eventId: string, accepted: boolean) =>
    (await import('./autonomy')).learnAutonomy(input, eventId, accepted),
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

export function readPermissions(turn: ReadTurn, deps = defaults) {
  const seen = new Set<string>()
  const { teamId, userId, sessionId } = turn

  return async (args: Permission, pending: () => Promise<boolean>) => {
    const { request, signal } = args
    const ref = request.toolCall.toolCallId

    if (seen.has(ref)) return
    seen.add(ref)
    if (
      !sameOwnerTurn(turn, args) ||
      !request.sessionId ||
      signal?.aborted ||
      !unambiguousOnce(request)
    )
      return
    const tool = readTool(args)

    if (!tool || !(await current(turn, request.sessionId)) || (await pending()) || signal?.aborted)
      return
    const input: BergaRead = { teamId, userId, originSessionId: sessionId, kind: 'read', tool }
    // A runtime id only disqualifies repeats. The backend identifies each
    // invocation, even if a new execution reuses every id in the transcript.
    const waitId = readWaitId()
    const allowed = await deps.use(input, JSON.stringify([turn.turnKey, turn.execution, waitId]))

    return {
      allowed,
      waitId,
      async observe(payload: Record<string, unknown>, bypass: () => Promise<boolean>) {
        const accepted = verifiedClick(teamId, { userId, sessionId, waitId, ref }, payload)

        if (allowed || accepted === undefined || (await bypass())) return
        if ((await current(turn, request.sessionId)) && !signal?.aborted)
          await deps.learn(input, waitId, accepted)
      },
    }
  }
}

export type ReadPermissions = ReturnType<typeof readPermissions>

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
