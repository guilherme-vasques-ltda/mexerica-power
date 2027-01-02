// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { privateRun, readPermissions } from '@/mexerica/berga/autonomy-read'
import { tasksAsk } from '@/mexerica/act-alone/task-edit'
import { permissionCall } from '@/mexerica/dispatched-tool/permission-name'
import { keepTaskYes, writesTask } from '@/mexerica/personal-areas-tools/task-yes'
import { planStatusPermissions } from '@/mexerica/plan-status-approval/permission'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'
import { skybergaAnswer } from '@/mexerica/skyberga/session-permission'

import { openToolCalls } from './chat-preview-tool-update'

import type { ReadPermissions } from '@/mexerica/berga/autonomy-read'
import type { callsById } from '@/mexerica/dispatched-tool/repeated-id'
import type { AskedCall } from '@/mexerica/skyberga/session-permission'
import type { PreviewChatTurnArgs, PreviewRunState, createPreviewToolLog } from './chat-preview-run'
import type {
  AcpHttpMcpServer,
  OpenAbPermissionHandler,
} from '@/lib/claude-code-preview/openab-acp-session'

type Bridge = Parameters<typeof permissionAfterPluginRead>[0]

// The local catalog leaves provider unset for Claude Code.
const permissionProvider = ({ endpoint: { provider, local, runtimeId } }: PreviewChatTurnArgs) =>
  provider ?? (local && runtimeId ? parseLocalRuntimeId(runtimeId)?.provider : undefined)

/**
 * Whether the person's own reads and tasks may go without a card here, whatever the AI: on a
 * computer, only on one that is theirs and that nobody else can use.
 */
const onOwnComputer = ({ endpoint: { local, runtimeId }, userId }: PreviewChatTurnArgs) =>
  !local || Boolean(local.alone && runtimeId && parseLocalRuntimeId(runtimeId)?.userId === userId)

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
  const provider = permissionProvider(args)
  const codex = provider === 'codex' && log !== undefined

  if (
    !args.signedIn ||
    !directOwnerMessage(args) ||
    !onOwnComputer(args) ||
    last?.role !== 'user' ||
    typeof last.id !== 'string' ||
    !last.id ||
    !teamId ||
    !turnKey ||
    (provider !== 'claude-code' && !codex)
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

/** Keeps a yes about My tasks where the server would ask again (task-consent.ts). */
async function keepAnswer(
  args: PreviewChatTurnArgs,
  turnKey: string,
  { request, knownTool }: Pick<Bridge, 'request' | 'knownTool'>,
  { outcome }: Awaited<ReturnType<OpenAbPermissionHandler>>,
) {
  const {
    sessionId,
    teamId,
    userId,
    endpoint: { runtimeId },
  } = args
  const option =
    outcome.outcome === 'selected' &&
    request.options.find(({ optionId }) => optionId === outcome.optionId)

  if (!option || !['allow_once', 'allow_always'].includes(option.kind)) return
  const { name, input } = permissionCall(request.toolCall, knownTool)
  const asks = writesTask(name) && teamId && (await tasksAsk({ teamId, userId }))

  if (!asks && onOwnComputer(args)) return
  await keepTaskYes(
    { sessionId, turnKey },
    { id: request.toolCall.toolCallId, name, input },
    option.kind === 'allow_always' && runtimeId ? { runtimeId } : undefined,
  )
}

export function turnPermissions(
  args: PreviewChatTurnArgs,
  state: PreviewRunState,
  servers: AcpHttpMcpServer[],
  turnKey: string,
  toolLog: ToolLog,
  {
    asked,
    lost,
    ...callbacks
  }: Pick<Bridge, 'handleTool' | 'onDecision' | 'automation' | 'beforeAsk'> & {
    asked: ReturnType<typeof callsById>['asked']
    /** Fires when the prompt's connection is lost: the runtime asks again on the next one. */
    lost: AbortSignal
  },
): OpenAbPermissionHandler {
  const turn = ownerReadTurn(args, servers, state, turnKey, toolLog)
  const { teamId, sessionId, userId } = args
  const ownerReads = turn && readPermissions(turn)
  const provider = permissionProvider(args)
  const planReads =
    teamId && provider === 'claude-code' && onOwnComputer(args)
      ? planStatusPermissions({ teamId, sessionId, userId })
      : undefined
  const reads: ReadPermissions = async (...input) =>
    (await ownerReads?.(...input)) ?? (await planReads?.(...input))

  // Mexerica: after a plugin read, every native or MCP call asks the person (MEP-593).
  return async (request) => {
    const heard = asked({
      request,
      knownTool: toolLog.states.get(request.toolCall.toolCallId),
    })
    const answer = await permissionAfterPluginRead({
      userId: args.actorUserId ?? args.userId,
      conversationOwnerUserId: args.userId,
      conversationId: args.sessionId,
      provider,
      ...heard,
      ...(provider === 'codex' && request.mcpApproval
        ? { otherCalls: openBeside(toolLog, request.toolCall.toolCallId) }
        : {}),
      emit: state.emit,
      signal: AbortSignal.any([state.signal, lost]),
      run: args.run,
      reads,
      ...(teamId && args.humanTurn && (args.actorUserId ?? userId) === userId
        ? {
            skyberga: (call: AskedCall) =>
              skybergaAnswer({ userId, teamId, sessionId, turnHuman: true }, call),
          }
        : {}),
      ...callbacks,
    })

    await keepAnswer(args, turnKey, heard, answer).catch(() => undefined)

    return answer
  }
}
