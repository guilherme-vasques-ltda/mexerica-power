// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { privateRun, readPermissions } from '@/mexerica/berga/autonomy-read'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { alarmId } from '@/mexerica/todo-policy/continuation'
import { turnInputMessages } from './turn-start-frame'
import { ownLoopResult } from '@/mexerica/loops/permission'
import { planStatusPermissions } from '@/mexerica/plan-status-approval/permission'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'
import { skybergaAnswer } from '@/mexerica/skyberga/session-permission'

import { openToolCalls } from './chat-preview-tool-update'

import type { ReadPermissions } from '@/mexerica/berga/autonomy-read'
import type { AskedCall } from '@/mexerica/skyberga/session-permission'
import type { PreviewChatTurnArgs, PreviewRunState, createPreviewToolLog } from './chat-preview-run'
import type {
  AcpHttpMcpServer,
  OpenAbPermissionHandler,
} from '@/lib/claude-code-preview/openab-acp-session'

type Bridge = Parameters<typeof permissionAfterPluginRead>[0]

function directOwnerMessage(args: PreviewChatTurnArgs) {
  return (
    args.humanTurn &&
    args.origin === 'user' &&
    args.actorUserId === args.userId &&
    !args.resume &&
    !args.channelTurn &&
    !args.slackThread &&
    !args.scheduledTriggerId
  )
}

function loopWake(args: PreviewChatTurnArgs) {
  if (
    args.origin !== 'trigger' ||
    args.resume ||
    args.humanTurn ||
    args.run.trace?.route !== 'agent.resource' ||
    args.run.deadlineAt === undefined ||
    args.channelTurn ||
    args.run.channelIds?.length ||
    args.scheduledTriggerId ||
    args.automationId ||
    args.slackThread ||
    (args.actorUserId && args.actorUserId !== args.userId)
  )
    return
  const incoming = turnInputMessages(args.messages)
  const message = incoming[0]
  const metadata = parseMessageMetadata(message?.metadata)

  if (incoming.length !== 1 || metadata?.source !== 'agent.resource' || metadata.unattested) return
  const id = alarmId({ metadata })

  return id && message?.id === 'reminder-task-' + id ? id : undefined
}

export function directFollowUpInput(args: PreviewChatTurnArgs) {
  if (
    !directOwnerMessage(args) ||
    !args.signedIn ||
    args.queued ||
    args.run.trace?.route !== '/agent/chat'
  )
    return
  const incoming = turnInputMessages(args.messages)

  return incoming.length === 1 ? incoming[0] : undefined
}

type ToolLog = ReturnType<typeof createPreviewToolLog>

/** The calls to Mexerica's own tools still waiting on a result, besides the one asked about. */
const openBeside = (log: ToolLog, toolCallId: string) =>
  openToolCalls(log).flatMap((id) => {
    const call = id === toolCallId ? undefined : log.states.get(id)

    return call?.mcpToolName ? [call] : []
  })

/** Those calls, or undefined when the one asked about is not open itself. */
function otherOpenCalls(log: ToolLog) {
  return (toolCallId: string) =>
    openToolCalls(log).includes(toolCallId) ? openBeside(log, toolCallId) : undefined
}

export function ownerReadTurn(
  args: PreviewChatTurnArgs,
  servers: AcpHttpMcpServer[],
  state: PreviewRunState,
  /** The execution id this turn saved as `activeTurnKey`, never the HTTP request's own id. */
  turnKey: string,
  log?: ToolLog,
) {
  const { teamId, sessionId, userId, run } = args
  const last = args.messages.at(-1)
  const codex = args.endpoint.provider === 'codex' && log !== undefined

  if (
    !args.signedIn ||
    !directOwnerMessage(args) ||
    last?.role !== 'user' ||
    typeof last.id !== 'string' ||
    !last.id ||
    !teamId ||
    !turnKey ||
    (args.endpoint.provider !== 'claude-code' && !codex)
  )
    return
  const execution = toolsExecution(servers, args)

  if (!execution) return

  return {
    teamId,
    sessionId,
    userId,
    turnKey,
    messageId: last.id,
    execution,
    ...(codex ? { otherOpenCalls: otherOpenCalls(log) } : {}),
    privateRun: async () =>
      (await privateRun(run)) && (run === state.current() || (await privateRun(state.current()))),
  }
}

function toolsMount(servers: AcpHttpMcpServer[]) {
  // These are previewSessionAccess's own declarations, before the runtime
  // replaces bearer-only HTTP servers with its stdio bridge.
  const mounts = servers.filter((server) => server.name === 'nuphos-tools')
  const mount = mounts[0]

  if (mounts.length !== 1 || mount?.type !== 'http' || mount.headers.length !== 1) return
  const header = mount.headers[0]

  if (header?.name !== 'Authorization' || !header.value.startsWith('Bearer ')) return

  return { url: mount.url.split('?')[0], token: header.value.slice(7) }
}

function toolsExecution(
  servers: AcpHttpMcpServer[],
  { sessionId, teamId, userId }: PreviewChatTurnArgs,
) {
  const mount = toolsMount(servers)
  const path = `/agent-sessions/${sessionId}/teams/${teamId}/mcp-tools`

  if (!mount) return
  try {
    const claims = verifyPreviewMcpToken(mount.token, path)

    if (
      !claims?.hum ||
      !claims.jti ||
      claims.act ||
      claims.lim ||
      claims.sub !== userId ||
      claims.own !== userId ||
      claims.sid !== sessionId ||
      claims.tid !== teamId ||
      mount.url !== claims.ori + path
    )
      return

    return claims.jti
  } catch {
    return
  }
}

export function turnPermissions(
  args: PreviewChatTurnArgs,
  state: PreviewRunState,
  servers: AcpHttpMcpServer[],
  turnKey: string,
  toolLog: ToolLog,
  callbacks: Pick<Bridge, 'handleTool' | 'onDecision' | 'automation' | 'beforeAsk'>,
  unmixed: () => boolean = () => false,
): OpenAbPermissionHandler {
  const turn = ownerReadTurn(args, servers, state, turnKey, toolLog)
  const { teamId, sessionId, userId } = args
  const alarm = loopWake(args)
  const ownerReads = turn && readPermissions(turn)
  const planReads =
    teamId && args.endpoint.provider === 'claude-code'
      ? planStatusPermissions({ teamId, sessionId, userId })
      : undefined
  const reads: ReadPermissions = async (...input) =>
    (await ownerReads?.(...input)) ?? (await planReads?.(...input))

  // Mexerica: after a plugin read, every native or MCP call asks the person (MEP-593).
  return (request) =>
    permissionAfterPluginRead({
      userId: args.actorUserId ?? args.userId,
      conversationOwnerUserId: args.userId,
      conversationId: args.sessionId,
      request,
      knownTool: toolLog.states.get(request.toolCall.toolCallId),
      ...(args.endpoint.provider === 'codex' && request.mcpApproval
        ? { otherCalls: openBeside(toolLog, request.toolCall.toolCallId) }
        : {}),
      emit: state.emit,
      signal: state.signal,
      run: args.run,
      reads,
      ...(alarm
        ? {
            loopResult: async (tool: string | null, input: unknown) => {
              if (!unmixed() || state.current() !== args.run || args.run.channelIds?.length)
                return false
              const codex = args.endpoint.provider === 'codex'

              if (codex && otherOpenCalls(toolLog)(request.toolCall.toolCallId)?.length !== 0)
                return false

              return ownLoopResult(
                { teamId, sessionId, userId, turnKey, alarm },
                request,
                toolLog.states.get(request.toolCall.toolCallId),
                tool,
                input,
                codex,
              )
            },
          }
        : {}),
      ...(teamId && args.humanTurn && (args.actorUserId ?? userId) === userId
        ? {
            skyberga: (call: AskedCall) =>
              skybergaAnswer({ userId, teamId, sessionId, turnHuman: true }, call),
          }
        : {}),
      ...callbacks,
    })
}
