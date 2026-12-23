// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { privateRun, readPermissions } from '@/mexerica/berga/autonomy-read'
import { planStatusPermissions } from '@/mexerica/plan-status-approval/permission'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'

import type { ReadPermissions } from '@/mexerica/berga/autonomy-read'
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

export function ownerReadTurn(
  args: PreviewChatTurnArgs,
  servers: AcpHttpMcpServer[],
  state: PreviewRunState,
) {
  const { teamId, sessionId, userId, run } = args
  const last = args.messages.at(-1)
  const turnKey = run.trace?.requestId

  if (
    !args.signedIn ||
    !directOwnerMessage(args) ||
    last?.role !== 'user' ||
    typeof last.id !== 'string' ||
    !last.id ||
    !teamId ||
    !turnKey ||
    args.endpoint.provider !== 'claude-code'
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
  toolLog: ReturnType<typeof createPreviewToolLog>,
  callbacks: Pick<Bridge, 'handleTool' | 'onDecision' | 'automation'>,
): OpenAbPermissionHandler {
  const turn = ownerReadTurn(args, servers, state)
  const { teamId, sessionId, userId } = args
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
      emit: state.emit,
      signal: state.signal,
      run: args.run,
      reads,
      ...callbacks,
    })
}
