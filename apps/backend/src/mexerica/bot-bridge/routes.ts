// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { AppError } from '@/lib/errors'
import { authenticateSession, authenticateToken } from '@/lib/identity/auth'
import { redisEnabled } from '@/lib/redis'

import { agentRemotes, agentStatus, connectAgent, disconnectAgent, openAgent } from './agents'
import { BellSetupError, setBell, switchBell, testBell } from './bell'
import { attach, enroll, invite, list, pause, revoke, rotate, schedule } from './channel'
import { connector } from './connector'
import { createOriginalMcp } from './mcp'
import { operation } from './operations'
import { personalCapy, supportsPersonalCapy } from './personal-capy'
import { capyLinks } from './personal-capy-links'
import { withoutBridgeTelemetry } from './privacy'
import { bridgeCapabilities, offeredProviders } from './providers'
import { takeMcpSlot } from './rate-limit'
import { requestReceipts } from './receipts'
import { bridgeLinks } from './store'
import { ask } from './turns'

import type { ExternalBotProvider } from './providers'
import type { Scope } from './store'
import type { Context } from 'hono'
import type { ClientSession } from 'mongodb'

type BridgeVariables = {
  userId: string
  sessionId: string
  previewConversationOwnerUserId?: string
  cliToken?: unknown
  agentRun?: boolean
  conversationAgent?: unknown
  agent?: unknown
}
export const GROK_BRIDGE_PATH = '/mexerica-bot-bridge'
const mcpHeaders = ['Authorization', 'Origin', 'Content-Type', 'Accept', 'MCP-Protocol-Version']

export function createBotBridge({
  allowed,
  global = false,
  disabledTeams = [],
  prefix = GROK_BRIDGE_PATH,
  takeSlot = takeMcpSlot,
  offProviders = [],
  privateAddress = true,
}: {
  allowed: readonly Scope[]
  global?: boolean
  disabledTeams?: readonly string[]
  /** Providers switched off on this server: not announced and no new connection. */
  offProviders?: readonly ExternalBotProvider[]
  /** Whether the connector also answers at the address that carries its secret. */
  privateAddress?: boolean
  prefix?: string
  takeSlot?: typeof takeMcpSlot
}) {
  let indexes: Promise<unknown> | undefined
  const app = new Hono<{ Variables: BridgeVariables }>()
  const ensureIndexes = () => {
    indexes ??= Promise.all([
      bridgeLinks().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      bridgeLinks().createIndex({ bearer: 1 }, { unique: true, sparse: true }),
    ]).catch((error: unknown) => {
      indexes = undefined
      throw error
    })

    return indexes
  }

  app.onError((error, c) => {
    c.header('Cache-Control', 'no-store')
    const message = error instanceof BellSetupError ? error.message : 'Operação indisponível.'

    if (error instanceof BellSetupError || (error instanceof AppError && error.status < 500))
      return c.json({ error: { code: error.code, message } }, error.status)

    return c.json({ error: { code: 'bridge_temporary', message } }, 503)
  })
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    if ((!global && !allowed.length) || c.req.method !== 'POST') return c.body(null, 404)
    const url = new URL(c.req.url)

    if (url.href !== `${url.origin}${c.req.path}`) return c.body(null, 404)
    await withoutBridgeTelemetry(next)
  })
  const mcpPath = `${prefix}/mcp`
  const inbox = (fromAddress: boolean) =>
    createOriginalMcp(async (token, room) => {
      await ensureIndexes()
      try {
        return await connector(token, room, { global, allowed, disabledTeams, fromAddress })
      } catch (error) {
        if (error instanceof AppError && error.status < 500) return
        throw error
      }
    }, mcpPath)
  const byHeader = inbox(false)
  const byAddress = inbox(true)
  const serve = async (
    c: Context<{ Variables: BridgeVariables }>,
    credential: string | undefined,
    mcp: ReturnType<typeof createOriginalMcp>,
  ) => {
    if (c.req.raw.headers.has('Origin')) return c.body(null, 403)
    if (Number(c.req.header('Content-Length')) > 48_000) return c.body(null, 413)
    const slot = await takeSlot(credential)

    if (slot === 'unavailable') return c.body(null, 503)
    if (slot === 'limited') {
      c.header('Retry-After', '1')

      return c.body(null, 429)
    }
    const headers = new Headers()

    for (const name of mcpHeaders) {
      const value = c.req.header(name)

      if (value !== undefined) headers.set(name, value)
    }
    if (mcp === byAddress) headers.set('Authorization', `Bearer ${credential}`)

    return mcp(
      new Request(new URL(mcpPath, c.req.url).href, {
        method: 'POST',
        headers,
        body: c.req.raw.body,
        duplex: 'half',
      }),
    )
  }

  app.post('/mcp', async (c) => {
    if (c.req.path !== mcpPath) return c.body(null, 404)

    return serve(
      c,
      /^Bearer ([\w-]{43})$/u.exec(c.req.header('Authorization') ?? '')?.[1],
      byHeader,
    )
  })
  // For apps that add a connector with no sign-in: the secret is the address. It never reaches a
  // log or trace (see `maskStorageTickets`), and `rotate` replaces it.
  app.post('/k/:secret/mcp', async (c) => {
    const secret = c.req.param('secret')

    if (
      !privateAddress ||
      c.req.path !== `${prefix}/k/${secret}/mcp` ||
      !/^[\w-]{43}$/u.test(secret)
    )
      return c.body(null, 404)

    return serve(c, secret, byAddress)
  })
  app.post(
    '/owner/:teamId',
    async (c, next) => {
      const teamId = c.req.param('teamId')

      if (
        !/^[a-f0-9]{24}$/u.test(teamId) ||
        disabledTeams.includes(teamId) ||
        (!global && !allowed.some((scope) => scope.teamId === teamId))
      )
        throw new AppError(404, 'bridge_unavailable', 'Vínculo ou conversa indisponível.')
      const authorization = c.req.header('Authorization')

      if (!authorization) throw new AppError(401, 'unauthorized', 'Sessão necessária.')
      if (
        c.var.previewConversationOwnerUserId ||
        c.var.cliToken ||
        c.var.agentRun ||
        c.var.conversationAgent ||
        c.var.agent ||
        c.req.raw.headers.has('Origin')
      )
        throw new AppError(403, 'bridge_session_required', 'Use a sessão humana do aplicativo.')
      const token = /^Bearer (\S+)$/u.exec(authorization)?.[1]
      const identity = token && (await authenticateSession(token))

      if (!identity || !identity.sessionId)
        throw new AppError(403, 'bridge_session_required', 'Use a sessão humana do aplicativo.')
      if (
        !global &&
        !allowed.some((scope) => scope.teamId === teamId && scope.userId === identity.user.id)
      )
        throw new AppError(404, 'bridge_unavailable', 'Vínculo ou conversa indisponível.')
      c.set('userId', identity.user.id)
      c.set('sessionId', identity.sessionId)
      await next()
    },
    bodyLimit({ maxSize: 48_000, onError: (c) => c.body(null, 413) }),
    async (c) => {
      if (!/^application\/json(?:;|$)/iu.test(c.req.header('content-type') ?? ''))
        throw new AppError(400, 'bridge_invalid', 'Entrada inválida.')
      const parsed = operation.safeParse(await c.req.json().catch(() => null))

      if (!parsed.success) throw new AppError(400, 'bridge_invalid', 'Entrada inválida.')
      const scope = { userId: c.var.userId, teamId: c.req.param('teamId') }
      const op = parsed.data
      const capyOff = offProviders.includes('capy')
      const personal =
        op.kind === 'capy-captains' ||
        op.kind === 'capy-history' ||
        op.kind === 'capy-send' ||
        op.kind === 'capy-crew' ||
        op.kind === 'capy-subagents' ||
        op.kind === 'capy-tree' ||
        op.kind === 'capy-sources' ||
        op.kind === 'capy-link'

      if (
        (capyOff && personal) ||
        ((op.kind === 'agent-connect' || op.kind === 'agent-remotes' || op.kind === 'agent-open') &&
          offProviders.includes(op.provider))
      )
        throw new AppError(404, 'bridge_unavailable', 'Vínculo ou conversa indisponível.')
      if (op.kind === 'capy-history' && op.before !== undefined && op.after !== undefined)
        throw new AppError(400, 'bridge_invalid', 'Entrada inválida.')
      await ensureIndexes()

      if (op.kind === 'list') return c.json(await list(scope))
      if (op.kind === 'receipts')
        return c.json(await requestReceipts(scope, op.channel, op.requestIds))
      if (op.kind === 'capabilities')
        return c.json({
          ...bridgeCapabilities(offProviders, privateAddress),
          ...(!capyOff &&
          (takeSlot !== takeMcpSlot || redisEnabled()) &&
          (await supportsPersonalCapy())
            ? { personalCapy: 3, capyProjects: 1 }
            : {}),
        })
      if (personal) {
        const slot = await takeSlot(`personal-capy:${scope.teamId}:${scope.userId}`)

        if (slot === 'limited') {
          c.header('Retry-After', '1')

          return c.body(null, 429)
        }
        if (slot === 'unavailable')
          throw new AppError(503, 'bridge_temporary', 'Operação indisponível.')
        const token = /^Bearer (\S+)$/u.exec(c.req.header('Authorization') ?? '')?.[1]

        const checkSession = async (session: ClientSession) => {
          const live = token && (await authenticateToken(token, false, session))

          if (!live || live.sessionId !== c.var.sessionId || live.user.id !== scope.userId)
            throw new AppError(403, 'bridge_session_required', 'Use a sessão humana do aplicativo.')
        }

        return c.json(
          op.kind === 'capy-tree' || op.kind === 'capy-sources' || op.kind === 'capy-link'
            ? await capyLinks(scope, op, checkSession)
            : await personalCapy(scope, op, checkSession),
        )
      }
      if (op.kind === 'invite') {
        const provider = op.provider ?? 'grok'

        if (!offeredProviders(offProviders, privateAddress).includes(provider))
          throw new AppError(404, 'bridge_unavailable', 'Vínculo ou conversa indisponível.')

        return c.json(await invite(scope, op.name, op.account, provider))
      }
      if (op.kind === 'enroll') return c.json(await enroll(scope, op.id, op.code))
      if (op.kind === 'attach') await attach(scope, op.id, op.channel, op.mode)
      if (op.kind === 'ask') return c.json(await ask(scope, op.id, op.channel, op.request, op.text))
      if (op.kind === 'revoke') await revoke(scope, op.id, op.channel)
      if (op.kind === 'rotate') return c.json(await rotate(scope, op.id))
      if (op.kind === 'schedule' && op.from > op.to)
        throw new AppError(400, 'bridge_invalid', 'Entrada inválida.')
      if (op.kind === 'schedule')
        await schedule(scope, op.id, { from: op.from, to: op.to, timeZone: op.timeZone })
      if (op.kind === 'pause') await pause(scope, op.id, op.channel, op.paused)
      if (op.kind === 'bell') await setBell(scope, op.id, op.url, op.key)
      if (op.kind === 'bell-switch') await switchBell(scope, op.id, op.on)
      if (op.kind === 'bell-test') return c.json(await testBell(scope, op.id))
      if (op.kind === 'agent-status') return c.json(await agentStatus(scope))
      if (op.kind === 'agent-connect') await connectAgent(scope, op.provider, op.key, op.org)
      if (op.kind === 'agent-remotes') return c.json(await agentRemotes(scope, op.provider))
      if (op.kind === 'agent-open')
        return c.json(await openAgent(scope, op.provider, op.remote, op.name))
      if (op.kind === 'agent-disconnect') await disconnectAgent(scope, op.provider)

      return c.json({ ok: true })
    },
  )
  app.all('*', (c) => c.body(null, 404))

  return app
}
