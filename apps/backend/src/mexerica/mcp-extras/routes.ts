import { Hono } from 'hono'

import { credentialSource } from '@/lib/agent/db/credential-source'
import { decryptCustomMcpSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { enforceConfiguredConnectionPolicy } from '@/mexerica/connection-policy-store'
import { hasDuplicateKeys, readCappedBody } from '@/mexerica/strict-json'
import {
  assertConversationSendable,
  readTeamIdCandidate,
  resolveVerifiedTeamId,
} from '@/routes/agent/team-scope'
import { normalizeCredentialAccess } from '@/routes/agent-sessions/credential-normalize'

import { validateElicitationContent } from './elicitation-schema'
import { defaultElicitationStore, toElicitationCardView } from './elicitation-store'
import { getRemoteMcpPrompt, listRemoteMcpPrompts } from './prompts-client'
import { expandPromptForScope, listPromptsForScope } from './routes-prompts'

import type { ElicitationStore } from './elicitation-store'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'
import type { ObjectId } from 'mongodb'

type Ctx = Context<{ Variables: AuthVariables }>
export type PromptServerScope = { teamId: string; botId: string; mcpServerIds: string[] }

const MAX_BODY_BYTES = 32 * 1024
const ID_RE = /^[A-Za-z0-9-]{1,64}$/u

export type McpExtrasRouteDeps = {
  store: Pick<ElicitationStore, 'listPending' | 'get' | 'decide'>
  resolveScope: (c: Ctx, userId: string, sessionId: string) => Promise<PromptServerScope | null>
  findServers: (teamId: string, ids: ObjectId[]) => Promise<TeamMcpServer[]>
  decryptSecret: typeof decryptCustomMcpSecret
  enforcePolicy: typeof enforceConfiguredConnectionPolicy
  listPrompts: typeof listRemoteMcpPrompts
  getPrompt: typeof getRemoteMcpPrompt
  now: () => number
}

async function defaultResolveScope(
  c: Ctx,
  userId: string,
  sessionId: string,
): Promise<PromptServerScope | null> {
  const given = c.req.query('teamId')

  if (given !== undefined && !given.trim()) return null
  const asked = readTeamIdCandidate(c)
  const teamId = await resolveVerifiedTeamId(c, asked)

  if (asked && teamId !== asked) return null
  if (!teamId || !(await getTeamMembership(userId, teamId))) return null
  const conv = await assertConversationSendable(sessionId, userId, teamId)

  if (!conv || conv.archivedAt || conv.kind === 'channel') return null
  const source = await credentialSource(conv)
  const access = normalizeCredentialAccess(source.credentialAccess)

  return { teamId, botId: source.sessionId, mcpServerIds: access.mcpServerIds }
}

const liveDeps: McpExtrasRouteDeps = {
  store: defaultElicitationStore,
  resolveScope: defaultResolveScope,
  findServers: async (teamId, ids) =>
    await teamMcpServers()
      .find({ teamId, _id: { $in: ids } })
      .toArray(),
  decryptSecret: decryptCustomMcpSecret,
  enforcePolicy: enforceConfiguredConnectionPolicy,
  listPrompts: listRemoteMcpPrompts,
  getPrompt: getRemoteMcpPrompt,
  now: () => Date.now(),
}

function parseJsonBody(raw: Uint8Array): Record<string, unknown> {
  let text: string

  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)
  } catch {
    throw new AppError(400, 'invalid_request', 'Request body must be valid UTF-8.')
  }
  if (hasDuplicateKeys(text)) {
    throw new AppError(400, 'invalid_request', 'Duplicate JSON keys are not allowed.')
  }
  let parsed: unknown

  try {
    parsed = JSON.parse(text)
  } catch {
    throw new AppError(400, 'invalid_request', 'Request body must be valid JSON.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppError(400, 'invalid_request', 'Request body must be a JSON object.')
  }

  return parsed as Record<string, unknown>
}

export function createMcpExtrasRoutes(deps: McpExtrasRouteDeps = liveDeps) {
  const routes = new Hono<{ Variables: AuthVariables }>()

  async function requireHumanScope(c: Ctx): Promise<PromptServerScope> {
    c.header('Cache-Control', 'no-store')
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
      throw new AppError(403, 'session_required', 'Sign in on this device to access MCP controls.')
    }
    const scope = await deps.resolveScope(c, c.get('userId'), c.req.param('sessionId') ?? '')

    if (!scope) throw new AppError(404, 'not_found', 'Conversation not found.')

    return scope
  }

  routes.get('/conversations/:sessionId/mcp-elicitations', async (c) => {
    const scope = await requireHumanScope(c)
    const items = await deps.store.listPending(
      scope.teamId,
      c.req.param('sessionId'),
      c.get('userId'),
      deps.now(),
    )

    return c.json({ version: 1, items: items.map(toElicitationCardView) })
  })

  routes.post('/conversations/:sessionId/mcp-elicitations/:elicitationId/respond', async (c) => {
    const scope = await requireHumanScope(c)
    const sessionId = c.req.param('sessionId')
    const elicitationId = c.req.param('elicitationId')

    if (!ID_RE.test(elicitationId)) throw new AppError(404, 'not_found', 'Elicitation not found.')
    const raw = await readCappedBody(c.req.raw, MAX_BODY_BYTES)

    if (!raw) throw new AppError(413, 'payload_too_large', 'Request body exceeds 32 KiB limit.')
    const body = parseJsonBody(raw)
    const action = body.action

    if (action !== 'accept' && action !== 'decline') {
      throw new AppError(400, 'invalid_request', 'action must be "accept" or "decline".')
    }
    const revision =
      typeof body.revision === 'number' && Number.isSafeInteger(body.revision)
        ? body.revision
        : undefined
    const existing = await deps.store.get(scope.teamId, sessionId, elicitationId)

    if (!existing) throw new AppError(404, 'not_found', 'Elicitation not found.')
    if (existing.actorUserId !== c.get('userId')) {
      throw new AppError(403, 'forbidden', 'Only the requesting user may answer this elicitation.')
    }
    let validatedContent: Record<string, unknown> | undefined

    if (action === 'accept' && existing.mode === 'form') {
      const checked = validateElicitationContent({ fields: existing.fields ?? [] }, body.content)

      if (!checked.ok) {
        throw new AppError(400, 'invalid_field', checked.message, {
          field: checked.field,
          problem: checked.problem,
        })
      }
      validatedContent = checked.content
    }
    const decided = await deps.store.decide({
      teamId: scope.teamId,
      sessionId,
      id: elicitationId,
      actorUserId: c.get('userId'),
      action,
      content: validatedContent,
      revision,
      now: deps.now(),
    })

    if (!decided.ok) {
      if (decided.code === 'not_found')
        throw new AppError(404, 'not_found', 'Elicitation not found.')
      if (decided.code === 'forbidden') throw new AppError(403, 'forbidden', 'Forbidden.')
      if (decided.code === 'expired') throw new AppError(410, 'expired', 'Elicitation expired.')
      if (decided.code === 'revision_mismatch') {
        throw new AppError(409, 'revision_mismatch', 'Elicitation state changed.')
      }
      throw new AppError(409, 'already_decided', 'Elicitation was already decided.')
    }

    return c.json({ ok: true, id: decided.record._id, action, status: decided.record.status })
  })

  routes.get('/conversations/:sessionId/mcp-prompts', async (c) => {
    const scope = await requireHumanScope(c)

    return c.json(await listPromptsForScope(scope, deps))
  })

  routes.post('/conversations/:sessionId/mcp-prompts/:serverId/:promptName', async (c) => {
    const scope = await requireHumanScope(c)

    return c.json(
      await expandPromptForScope({
        scope,
        rawServerId: c.req.param('serverId'),
        promptName: c.req.param('promptName'),
        request: c.req.raw,
        deps,
        parseJsonBody,
      }),
    )
  })

  return routes
}
