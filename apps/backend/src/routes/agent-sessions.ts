// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */
import { Hono } from 'hono'

import { agentSubjectId, verifyAgentForActor } from '@/lib/agents/identity'
import { agentSessionClusterContexts, renderAgentKubeconfig } from '@/lib/byos/agent-kubeconfig'
import { listSelectedCredentials } from '@/lib/claude-code-preview/credential-listing'
import {
  CREDENTIALS_MCP_SURFACE,
  credentialsMcpTools,
} from '@/lib/claude-code-preview/credentials-mcp-surface'
import { scopedPathAllowed, verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import {
  isStaleTurnBoundContext,
  resolvePreviewToolContext,
} from '@/lib/claude-code-preview/preview-tool-context-resolve'
import {
  dashboardPanelAgent,
  dashboardPanelSessionId,
  verifyDashboardPanelToken,
} from '@/lib/dashboards/panel-principal'
import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import { answerMcp } from '@/lib/mcp/http-answer'
import {
  calledToolName,
  callsToolNamed,
  callsTools,
  fail,
  handleMcpHttpPayload,
} from '@/lib/mcp/protocol'
import { createTeamMcpProxyHandler } from '@/lib/mcp/proxy'
import { countPluginExecute } from '@/mexerica/connector-usage/count'
import { assertPackageRoutineCaller } from '@/mexerica/bot-packages/routine-connections'
import { notesAnswer } from '@/mexerica/berga/answered'
import { chatTools } from '@/mexerica/engine/chat'
import { auditNativeTools } from '@/mexerica/mcp-call-audit/native'
import { runtimeMcpCatalog } from '@/mexerica/mcp-discovery/runtime-catalog'
import { planFirstGate } from '@/mexerica/plan-first/gate'
import { callerMayReach, reservedObserver } from '@/mexerica/reserved-bots/caller'
import { asAgent } from '@/mexerica/reserved-bots/scope'
import { webRefusal } from '@/mexerica/chrome-extension/web-lock'
import { withPlanStatus } from '@/mexerica/plan-status-approval/execution'
import { requireAuth, requireTeamMember } from '@/middleware/auth'
import { accountScoped } from '@/routes/agent-sessions/aws'
import { betterStackScoped } from '@/routes/agent-sessions/betterstack'
import {
  cloudflareScoped,
  hetznerScoped,
  linodeScoped,
} from '@/routes/agent-sessions/cloud-accounts'
import { cnCloudScoped } from '@/routes/agent-sessions/cn-clouds'
import { projectScoped } from '@/routes/agent-sessions/gcp'
import { routineCatalogForAgent } from '@/routes/agent-sessions/routine-catalog'
import { asanaScoped, jiraScoped, linearScoped } from '@/routes/agent-sessions/issue-trackers'
import { requireCloudCredentialRole } from '@/routes/agent-sessions/shared'
import { tailscaleScoped } from '@/routes/agent-sessions/tailscale'
import { sessionScopedConnectors } from '@/routes/agent-sessions/token-connectors'
import { uptimeKumaScoped } from '@/routes/agent-sessions/uptime-kuma'
import { zeaburScoped } from '@/routes/agent-sessions/zeabur'
import { fileTransfersRoutes, readerDownloads } from '@/routes/file-transfers'
import { conversationTeamApiPathAllowed } from '@/routes/teams/conversation-api-routes'

import type { AgentRef } from '@/lib/agents/identity'
import type { McpSurface, ToolHandler } from '@/lib/mcp/protocol'
import type { ChatAuth } from '@/mexerica/engine/chat'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { AgentVars } from '@/routes/agent-sessions/shared'
import type { FileTransferVariables } from '@/routes/file-transfers'
import type { Context, MiddlewareHandler } from 'hono'

/**
 * Agent-side routes — called from inside the sandbox using NUPHOS_TOKEN. The
 * session id in the path identifies which agent is calling; we verify that
 * the authenticated user owns that session before honoring the request.
 */
export const agentSessions = new Hono<{ Variables: AgentVars }>()

// This router is also dispatched internally by the ordinary /teams API for a
// conversation principal. Give standalone dispatches the same structured
// errors as the root app instead of Hono's plain-text 500 fallback.
agentSessions.notFound(notFoundHandler)
agentSessions.onError(errorHandler)

function bearerOf(header: string | undefined): string | undefined {
  return header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined
}

// Accept normal session tokens or runtime MCP tokens. A runtime bearer must match
// this path's session/team and pass the conversation-capability gates; never fall
// through into general access or expose a general token to configurable runtimes.
const previewMcpOrSessionAuth: MiddlewareHandler<{
  Variables: ChatAuth & { agent?: AgentRef }
}> = async (c, next) => {
  const bearer = bearerOf(c.req.header('Authorization'))

  if (bearer && verifyDashboardPanelToken(bearer)) return next()
  const claims = bearer ? verifyPreviewMcpToken(bearer, c.req.path) : null

  if (!claims) return requireAuth(c, next)
  if (await isTokenRevoked(claims)) {
    throw new AppError(401, 'token_revoked', 'This conversation token has been revoked')
  }
  if (!scopedPathAllowed(c.req.path, claims)) {
    throw new AppError(403, 'forbidden', 'This token is not valid for this path')
  }
  const agent = await verifyAgentForActor(claims.sub, claims.own, claims.sid)

  if (!agent) throw new AppError(403, 'forbidden', 'Session not found or not owned by caller')
  assertPackageRoutineCaller(claims, agent.activePackageScope)
  c.set('agent', {
    ...agent,
    ...(claims.lim ? { credentialLimit: claims.lim } : {}),
    ...(claims.tky ? { turnKey: claims.tky } : {}),
  })
  c.set('userId', claims.sub)
  c.set('previewConversationOwnerUserId', claims.own)
  if (claims.tky) c.set('previewTurnKey', claims.tky)
  if (claims.tor) c.set('previewTurnOrigin', claims.tor)
  if (claims.engine) c.set('engineGrant', claims.engine)
  if (claims.lim) c.set('previewCredentialLimit', claims.lim)
  await asAgent(c, { observer: claims.sid, userId: claims.sub, teamId: claims.tid }, next)
}

/** A dashboard panel token vends only the credential routes, read-only. */
const dashboardPanelSessionAuth: MiddlewareHandler<{ Variables: AgentVars }> = async (c, next) => {
  const bearer = bearerOf(c.req.header('Authorization'))
  const claims = bearer ? verifyDashboardPanelToken(bearer) : null

  if (!claims) return next()
  const match = /^(?:\/agent-sessions)?\/([^/]+)\/teams\/([^/]+)(\/.*)$/u.exec(c.req.path)
  const allowed =
    c.req.method === 'GET' &&
    match?.[1] === dashboardPanelSessionId(claims.pid) &&
    match[2] === claims.tid &&
    conversationTeamApiPathAllowed('GET', match[3] ?? '')
  const agent = allowed ? await dashboardPanelAgent(claims) : null

  if (!agent) throw new AppError(403, 'forbidden', 'This token is not valid for this path')
  c.set('userId', claims.sub)
  c.set('agent', agent)
  await asAgent(c, { observer: agent.sessionId, userId: claims.sub, teamId: claims.tid }, next)
}

agentSessions.use('*', previewMcpOrSessionAuth, dashboardPanelSessionAuth)
// Mexerica (MEP-1574): whatever credential came in, an agent works in no session across the line
// around a reserved Bot: neither its cards nor its tools, files and credentials. Here it acts as that
// session, so being able to read it is not enough.
agentSessions.use('/:sessionId/*', async (c, next) => {
  if (!(await callerMayReach(c, c.req.param('sessionId'), { reading: false })))
    throw new AppError(403, 'forbidden', 'Session not found or not owned by caller')
  await next()
})
agentSessions.get('/:sessionId/teams/:teamId/file-transfers/downloads', readerDownloads)

agentSessions.use('/:sessionId/*', async (c, next) => {
  const sessionId = c.req.param('sessionId')

  if (!sessionId) throw new AppError(400, 'invalid_request', 'Missing sessionId')
  if ((c.get('agent') as AgentRef | undefined)?.sessionId === sessionId) return next()
  const userId = c.get('userId')
  const conversationOwnerUserId = c.get('previewConversationOwnerUserId') ?? userId
  const ref = await verifyAgentForActor(userId, conversationOwnerUserId, sessionId)

  if (!ref) throw new AppError(403, 'forbidden', 'Session not found or not owned by caller')
  const credentialLimit = c.get('previewCredentialLimit')
  const turnKey = c.get('previewTurnKey')

  c.set('agent', {
    ...ref,
    ...(credentialLimit ? { credentialLimit } : {}),
    ...(turnKey ? { turnKey } : {}),
  })
  await next()
})

const teamScoped = new Hono<{ Variables: AgentVars & TeamAuthVariables & ChatAuth }>()

teamScoped.use('*', requireTeamMember())
teamScoped.use('*', planFirstGate())
teamScoped.use('*', requireCloudCredentialRole())
teamScoped.use('*', countPluginExecute())

// The Claude Code OpenAB runtime's credentials MCP lists what the
// conversation has selected (live, so mid-conversation changes reflect), then
// fetches each value through the per-provider routes below — same gate, no new
// authorization surface.
teamScoped.get('/selected-credentials', async (c) => {
  const entries = await listSelectedCredentials(c.get('agent'), c.get('teamId'))

  return c.json({ credentials: entries })
})

// Mexerica: Claude Code's hook asks before it opens a page (`_runtime/scripts/chrome-web.sh`), and that
// of Hermes before it searches, with the search it uses (search-asks.mjs).
teamScoped.get('/chrome-web', async (c) =>
  c.text((await webRefusal(c.get('agent').sessionId, c.req.query('search'))) ?? ''),
)

// The same view as an MCP server (Streamable HTTP, JSON mode) — attached to
// Claude Code preview sessions via ACP `mcpServers`. get_credential dispatches
// back through this router's own vending routes with the caller's bearer, so
// every fetch re-runs the full middleware gate above.
teamScoped.post('/mcp', async (c) => {
  const agent = c.get('agent')
  const teamId = c.get('teamId')
  const authorization = c.req.header('Authorization') ?? ''
  const vend = async (credentialPath: string) => {
    const response = await agentSessions.request(
      `/${agent.sessionId}/teams/${teamId}/${credentialPath}`,
      { headers: { Authorization: authorization } },
    )

    return { status: response.status, body: await response.text() }
  }

  return serveMcp(
    c,
    async () => ({
      surface: CREDENTIALS_MCP_SURFACE,
      tools: credentialsMcpTools(agent, teamId, vend),
    }),
    'credentials',
  )
})

// Nuphos's native tools (memory, dashboards, diagrams, triggers, …) as a second MCP
// server, rendered as cards via the run-frame bridge. Agents await initialize, so it skips the tools.
teamScoped.post('/mcp-tools', notesAnswer, (c) =>
  serveMcp(
    c,
    async (payload) => {
      const agent = c.get('agent')
      const ctx = await resolvePreviewToolContext({
        userId: agent.userId,
        conversationOwnerUserId: agent.conversationOwnerUserId,
        teamId: c.get('teamId'),
        sessionId: agent.sessionId,
        tokenTurnKey: c.get('previewTurnKey'),
        tokenTurnOrigin: c.get('previewTurnOrigin'),
      })

      const requireActiveTurn = callsToolNamed(payload, 'update_session_checkpoint')

      if (callsTools(payload) && isStaleTurnBoundContext(ctx, { requireActiveTurn }))
        throw new AppError(403, 'stale_turn_token', 'Turn token no longer matches the active turn')

      const current = {
        ...ctx,
        blockCodingPlugins: !c.get('previewConversationOwnerUserId'),
        ...(ctx.packageRoutine && agent.activePackageScope?.connections.length
          ? {
              routineCatalog: routineCatalogForAgent(
                c.req.header('Authorization') ?? '',
                ctx.teamId,
                ctx.locale,
              ),
            }
          : {}),
      }
      const tools = await chatTools(current, payload, c.get('engineGrant'))

      return withPlanStatus(tools, current, payload)
    },
    'tools',
  ),
)

async function serveMcp(
  c: Context<{ Variables: AgentVars & TeamAuthVariables }>,
  load: (payload: unknown) => Promise<{ surface: McpSurface; tools: Record<string, ToolHandler> }>,
  nativeServer: 'credentials' | 'tools',
) {
  let payload: unknown

  try {
    payload = await c.req.json()
  } catch {
    return c.json(fail(null, -32700, 'Parse error'), 400)
  }
  // Every tool is called on the same path, so the access log needs its name.
  c.set('toolName', calledToolName(payload))
  const { surface, tools } = await load(payload)
  const audited = callsTools(payload)
    ? auditNativeTools(tools, {
        teamId: c.get('teamId'),
        sessionId: c.get('agent').sessionId,
        serverKind: 'native',
        serverId: `native-${nativeServer}`,
      })
    : tools

  return answerMcp(c, handleMcpHttpPayload(payload, audited, surface))
}

// No server->client SSE stream; JSON-response mode only.
const sseUnsupported = (c: Context) =>
  c.json(fail(null, -32000, 'SSE stream not supported; use POST.'), 405)

teamScoped.get('/mcp', sseUnsupported)
teamScoped.get('/mcp-tools', sseUnsupported)

const teamMcpProxy = createTeamMcpProxyHandler({ discovery: runtimeMcpCatalog.open })

teamScoped.on(['POST', 'GET', 'DELETE'], '/mcp-servers/:serverId', notesAnswer, teamMcpProxy)

// Mounted under `/agent-sessions/:sessionId/teams/:teamId/...` for cloud/connector credentials and kubeconfigs.
teamScoped.route('/aws-accounts/:accountId', accountScoped)
teamScoped.route('/gcp-projects/:projectId', projectScoped)
teamScoped.route('/cloudflare-accounts/:accountId', cloudflareScoped)
teamScoped.route('/linode-accounts/:accountId', linodeScoped)
teamScoped.route('/hetzner-accounts/:accountId', hetznerScoped)
teamScoped.route('/', cnCloudScoped)
teamScoped.route('/betterstack-integrations/:integrationId', betterStackScoped)
teamScoped.route('/uptime-kuma-instances/:instanceId', uptimeKumaScoped)
teamScoped.route('/linear-workspaces/:bindingId', linearScoped)
teamScoped.route('/jira-sites/:bindingId', jiraScoped)
teamScoped.route('/asana-accounts/:bindingId', asanaScoped)
teamScoped.route('/', sessionScopedConnectors)
teamScoped.route('/tailscale-clients/:clientId', tailscaleScoped)
teamScoped.route('/zeabur-providers/:zeaburId', zeaburScoped)

// Vanta/Secureframe are read-only: the agent reads failing tests through the team-scoped,
// member-gated `/tests` proxy, never a raw-credential endpoint (see the prompt contract).

// File transfer — Desktop handlers tagged with the calling session and host runtime (MEP-392 r2).
const fileTransferScoped = new Hono<{ Variables: AgentVars & FileTransferVariables }>()

fileTransferScoped.use('*', async (c, next) => {
  c.set('transferSessionId', c.get('agent').sessionId)
  // Forward only what authentication stamped on the credential (AgentRef.runtimeId).
  const { runtimeId } = c.get('agent')

  if (runtimeId) c.set('transferRuntimeId', runtimeId)
  await next()
})
fileTransferScoped.route('/', fileTransfersRoutes)
teamScoped.route('/file-transfers', fileTransferScoped)

agentSessions.route('/:sessionId/teams/:teamId', teamScoped)

// Full-session kubeconfig: one context per cluster reachable through this
// session's selected credentials, across every provider. Credentials either
// come from the exec plugin (EKS/GKE) or are long-lived and embedded, so the
// config never expires. Fetched by sync-clusters.sh at sandbox start (and on
// demand). 204 when the session has no team or no reachable clusters, so the
// sync script leaves ~/.kube/config alone.
agentSessions.get('/:sessionId/kubeconfig', async (c) => {
  const agent = c.get('agent')
  // Membership is re-checked inside (the teamId comes from the stored session
  // row, not a middleware-gated path param, so a user removed from the team
  // must not keep enumerating its cluster inventory through an old session).
  const resolved = await agentSessionClusterContexts(agent.userId, agent.sessionId, {
    fresh: c.req.query('fresh') === '1',
    scope: c.req.query('scope') === 'onprem' ? 'onprem' : 'all',
  })

  if (!resolved || resolved.contexts.length === 0) return c.body(null, 204)

  c.header('Content-Type', 'application/yaml; charset=utf-8')
  c.header('X-Atlas-Agent', agentSubjectId(agent))

  return c.body(renderAgentKubeconfig(resolved.contexts))
})

// Lightweight identity check — handy for sandbox bootstrap scripts.
agentSessions.get('/:sessionId', (c) => {
  const agent = c.get('agent')

  return c.json({
    sessionId: agent.sessionId,
    userId: agent.userId,
    subjectId: agentSubjectId(agent),
  })
})
