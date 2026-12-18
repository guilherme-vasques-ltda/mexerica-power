// /mexerica/x-bot: what the extension asks (is the answer on, and answer this save), and the fixed
// OAuth callback the bot's one-time connection comes back to. The admin side is registered with
// the other admin routes. A server without these answers 404 and the extension asks for nothing.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { zv } from '@/lib/validate'

import { liveGate, requestAck } from './acks'
import { finishConnection, startConnection } from './connect'
import { connectDeps, liveAckDeps, xBotConfigured } from './live'
import { mongoBotTokenStore } from './token-store'

import type { AckDeps } from './acks'
import type { ConnectDeps } from './connect'
import type { BotTokenStore } from './token-store'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'

export type XBotRouteDeps = {
  configured: () => boolean
  tokens: () => BotTokenStore
  acks: () => AckDeps
  connect: () => ConnectDeps
  membership: (userId: string, teamId: string) => Promise<unknown>
}

const liveDeps: XBotRouteDeps = {
  configured: xBotConfigured,
  tokens: mongoBotTokenStore,
  acks: liveAckDeps,
  connect: connectDeps,
  membership: getTeamMembership,
}

type SignedIn = MiddlewareHandler<{ Variables: AuthVariables }>
type AdminCaller = { Variables: { adminUserId?: string } }

const objectId = z.string().regex(/^[0-9a-f]{24}$/i)
const statusUrl =
  /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/[a-z0-9_]{1,15}\/status\/(\d{1,25})(?:[/?#]|$)/i

export const ackBody = z
  .object({
    teamId: objectId,
    sessionId: z.string().min(1).max(200),
    postUrl: z.string().max(1_024).regex(statusUrl),
    replyText: z.string().max(4_000),
    locale: z.string().max(35).optional(),
  })
  .strict()

/** Each key is present only when on, so an old app reads nothing. */
export async function xBotCapabilities(deps: XBotRouteDeps): Promise<{ xBotAcks?: true }> {
  if (!deps.configured()) return {}
  const row = await deps.tokens().read()

  return row?.status === 'connected' ? { xBotAcks: true } : {}
}

const page = (title: string, text: string) =>
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1>${title}</h1><p>${text}</p></body></html>`

const OUTCOMES = {
  connected: ['Conta conectada', 'A @mexericabot está conectada. Pode fechar esta página.'],
  expired: ['Link vencido', 'Comece de novo pelo painel de administração.'],
  wrong_account: [
    'Conta errada',
    'Esta não é a conta do bot. Saia do X, entre como a conta do bot e comece de novo.',
  ],
  failed: ['Não deu certo', 'O X não confirmou a conexão. Tente de novo em alguns minutos.'],
} as const

/** \`requireAuth\` comes from the app, which owns the sign-in middleware. */
export function createXBotRoutes(requireAuth: SignedIn, deps: XBotRouteDeps = liveDeps) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.get('/capabilities', requireAuth, async (c) => c.json(await xBotCapabilities(deps)))

  app.post('/acks', requireAuth, zv('json', ackBody), async (c) => {
    if (c.get('agentRun') || c.get('cliToken')?.kind === 'agent')
      throw new AppError(403, 'session_required', 'Only a signed-in person can ask for this')
    const userId = c.get('userId')
    const body = c.req.valid('json')

    if (!(await deps.membership(userId, body.teamId)))
      throw new AppError(403, 'forbidden', 'You are not a member of this workspace')
    const postId = statusUrl.exec(body.postUrl)![1]!
    let status = 'off'

    try {
      status = await requestAck(deps.acks(), {
        userId,
        teamId: body.teamId,
        sessionId: body.sessionId,
        postId,
        replyText: body.replyText,
        ...(body.locale ? { locale: body.locale } : {}),
      })
    } catch (error) {
      logError('mexerica_x_bot_request_failed', error, {}, 'warn')
    }

    return c.json({ status }, 202)
  })

  app.get('/oauth/callback', async (c) => {
    const state = c.req.query('state') ?? ''
    const code = c.req.query('code') ?? ''
    const outcome =
      deps.configured() && state && code && !c.req.query('error')
        ? await finishConnection(deps.connect(), state, code)
        : 'failed'
    const [title, text] = OUTCOMES[outcome]

    return c.html(page(title, text), outcome === 'connected' ? 200 : 400)
  })

  return app
}

/** Instance admins: the bot's connection state, and the start of its one-time connection. */
export function xBotAdminRoutes(deps: XBotRouteDeps = liveDeps) {
  const admin = new Hono<AdminCaller>()

  admin.get('/mexerica/x-bot', async (c) => {
    const row = deps.configured() ? await deps.tokens().read() : null

    return c.json({
      configured: deps.configured(),
      status: row?.status ?? 'not_connected',
      ...(row
        ? {
            username: row.username,
            connectedAt: row.connectedAt,
            updatedAt: row.updatedAt,
            ...(row.statusReason ? { reason: row.statusReason } : {}),
          }
        : {}),
      pausedUntil: liveGate.pausedUntil ? new Date(liveGate.pausedUntil) : null,
      likesOff: liveGate.likesOff,
    })
  })

  admin.get('/mexerica/x-bot/connect', async (c) => {
    if (!deps.configured())
      throw new AppError(409, 'x_bot_not_configured', 'Set the X app keys and the token key first')

    return c.redirect(await startConnection(deps.connect(), c.get('adminUserId')!), 302)
  })

  return admin
}
