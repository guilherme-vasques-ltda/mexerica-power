// /mexerica/x-bot: what the extension asks (is the answer on, link my X account, answer this save),
// and the fixed OAuth callback every sign-in to X comes back to. The admin side (the bot's one-time
// connection) is mounted with the other admin routes, and again under /mexerica/x-bot/admin for an
// admin who just signed in on the web. A server without these answers 404 and the extension asks
// for nothing.
import { Hono } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { recordAdminAccess } from '@/mexerica/admin/audit'
import { zv } from '@/lib/validate'

import { liveGate, requestAck } from './acks'
import { claimLink, finishConnection, startBotConnection, startLink } from './connect'
import { connectDeps, liveAckDeps, redirectUri, xBotConfigured } from './live'
import { mongoXLinkStore } from './links'
import { mongoBotTokenStore } from './token-store'

import type { AckDeps } from './acks'
import type { ConnectDeps, ConnectOutcome } from './connect'
import type { XLinkStore } from './links'
import type { BotTokenStore } from './token-store'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context, MiddlewareHandler } from 'hono'

export type XBotRouteDeps = {
  configured: () => boolean
  tokens: () => BotTokenStore
  links: () => XLinkStore
  acks: () => AckDeps
  connect: () => ConnectDeps
  membership: (userId: string, teamId: string) => Promise<unknown>
  /** The public origin X sends browsers back to. */
  origin: () => string
}

const liveDeps: XBotRouteDeps = {
  configured: xBotConfigured,
  tokens: mongoBotTokenStore,
  links: mongoXLinkStore,
  acks: liveAckDeps,
  connect: connectDeps,
  membership: getTeamMembership,
  origin: () => new URL(redirectUri()).origin,
}

/** What the app hands these routes: its sign-in, and who the admin behind a request is. */
export type XBotAppAuth = {
  requireAuth: MiddlewareHandler<{ Variables: AuthVariables }>
  /** The admin of the panel's own sign-in. */
  adminOf: (c: Context) => Promise<string | null>
  /** The admin of a recent web sign-in; it counts only on the bot's connection pages. */
  webAdminOf: (c: Context) => Promise<string | null>
}

type AdminCaller = { Variables: { adminUserId?: string } }

const BIND_COOKIE = 'mexerica_x_oauth'
const BIND_PATH = '/mexerica/x-bot/oauth'
const BIND_SECONDS = 10 * 60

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

/** A person in the app: not a CLI token, not an agent run. */
const requirePerson: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
  if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun'))
    throw new AppError(403, 'session_required', 'Sign in to the app to do this')
  await next()
}

/** Each key is present only when on, so an old app reads nothing. */
export async function xBotCapabilities(deps: XBotRouteDeps): Promise<{ xBotAcks?: true }> {
  if (!deps.configured()) return {}
  const row = await deps.tokens().read()

  return row?.status === 'connected' ? { xBotAcks: true } : {}
}

const page = (title: string, text: string, form = '') =>
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1>${title}</h1><p>${text}</p>${form}</body></html>`

const OUTCOMES: Record<ConnectOutcome, readonly [string, string]> = {
  connected: ['Conta conectada', 'A conta do bot está conectada. Pode fechar esta página.'],
  linked: ['Conta do X ligada', 'Sua conta do X está ligada ao Mexerica. Pode fechar esta página.'],
  expired: ['Link vencido', 'Comece de novo.'],
  other_browser: ['Outro navegador', 'Termine a conexão no mesmo navegador em que ela começou.'],
  not_admin: ['Sem permissão', 'Entre como administrador do servidor e comece de novo.'],
  wrong_account: [
    'Conta errada',
    'Esta não é a conta do bot. Saia do X, entre como a conta do bot e comece de novo.',
  ],
  in_use: ['Conta já ligada', 'Esta conta do X já está ligada a outra conta do Mexerica.'],
  failed: ['Não deu certo', 'O X não confirmou a conexão. Tente de novo em alguns minutos.'],
}

function bindBrowser(c: Context, binding: string) {
  setCookie(c, BIND_COOKIE, binding, {
    path: BIND_PATH,
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: BIND_SECONDS,
  })
}

const SIGN_IN_FIRST = page(
  'Entre primeiro',
  'Entre como administrador do servidor em <a href="/auth/social/login">/auth/social/login</a> e volte a esta página em até 15 minutos.',
)

/** Lets a recent web sign-in of an admin through, on the bot's connection pages only. */
function webAdminGate(auth: XBotAppAuth): MiddlewareHandler<AdminCaller> {
  return async (c, next) => {
    const adminUserId = await auth.webAdminOf(c)

    if (!adminUserId) return c.html(SIGN_IN_FIRST, 401)
    if (c.req.method !== 'GET' && c.req.header('Sec-Fetch-Site') !== 'same-origin')
      throw new AppError(403, 'forbidden', 'Start the connection from its page')
    c.set('adminUserId', adminUserId)
    await next()
  }
}

/** `auth` comes from the app, which owns the sign-in and admin checks. */
export function createXBotRoutes(auth: XBotAppAuth, deps: XBotRouteDeps = liveDeps) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const person = [auth.requireAuth, requirePerson] as const

  app.get('/capabilities', auth.requireAuth, async (c) => c.json(await xBotCapabilities(deps)))

  app.get('/link', ...person, async (c) => {
    const link = deps.configured() ? await deps.links().get(c.get('userId')) : null

    return c.json(link ? { linked: true, username: link.username } : { linked: false })
  })

  app.post('/link', ...person, async (c) => {
    if (!deps.configured()) throw new AppError(404, 'x_bot_off', 'This server does not offer this')
    const ticket = await startLink(deps.connect(), c.get('userId'))

    return c.json({
      startUrl: `${deps.origin()}/mexerica/x-bot/link/start?ticket=${encodeURIComponent(ticket)}`,
    })
  })

  app.delete('/link', ...person, async (c) => {
    await deps.links().remove(c.get('userId'))

    return c.json({ ok: true })
  })

  app.post('/acks', ...person, zv('json', ackBody), async (c) => {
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

  app.get('/link/start', async (c) => {
    const ticket = c.req.query('ticket') ?? ''
    const claimed = deps.configured() && ticket ? await claimLink(deps.connect(), ticket) : null

    if (!claimed) return c.html(page(...OUTCOMES.expired), 400)
    bindBrowser(c, claimed.binding)

    return c.redirect(claimed.authorizeUrl, 302)
  })

  app.get('/oauth/callback', async (c) => {
    const state = c.req.query('state') ?? ''
    const code = c.req.query('code') ?? ''
    const binding = getCookie(c, BIND_COOKIE)

    setCookie(c, BIND_COOKIE, '', { path: BIND_PATH, maxAge: 0, secure: true, httpOnly: true })
    const outcome: ConnectOutcome =
      deps.configured() && state && code && !c.req.query('error')
        ? await finishConnection(deps.connect(), {
            state,
            code,
            ...(binding ? { binding } : {}),
            adminUserId: async () => (await auth.adminOf(c)) ?? (await auth.webAdminOf(c)),
          })
        : 'failed'
    const ok = outcome === 'connected' || outcome === 'linked'

    return c.html(page(...OUTCOMES[outcome]), ok ? 200 : 400)
  })

  const webAdmin = new Hono<AdminCaller>()

  webAdmin.use('*', webAdminGate(auth), recordAdminAccess)
  webAdmin.route('/', botConnectionPages(deps))
  app.route('/admin', webAdmin)

  return app
}

/** Instance admins, behind the panel's admin check: the same pages under /admin/mexerica/x-bot. */
export function xBotAdminRoutes(deps: XBotRouteDeps = liveDeps) {
  return new Hono<AdminCaller>().route('/mexerica/x-bot', botConnectionPages(deps))
}

/** The bot's connection state, and the start of its one-time connection. */
function botConnectionPages(deps: XBotRouteDeps) {
  const admin = new Hono<AdminCaller>()

  admin.get('/', async (c) => {
    const row = deps.configured() ? await deps.tokens().read() : null

    return c.json({
      configured: deps.configured(),
      status: row?.status ?? 'not_connected',
      ...(row
        ? {
            username: row.username,
            botUserId: row.botUserId,
            connectedAt: row.connectedAt,
            updatedAt: row.updatedAt,
            ...(row.statusReason ? { reason: row.statusReason } : {}),
          }
        : {}),
      pausedUntil: liveGate.pausedUntil ? new Date(liveGate.pausedUntil) : null,
      likesOff: liveGate.likesOff,
    })
  })

  admin.get('/connect', (c) =>
    c.html(
      page(
        'Conectar a conta do bot no X',
        'Entre no X como a conta do bot antes de continuar.',
        '<form method="post"><button type="submit">Conectar</button></form>',
      ),
    ),
  )

  admin.post('/connect', async (c) => {
    if (!deps.configured())
      throw new AppError(409, 'x_bot_not_configured', 'Set the X app keys and the token key first')
    const started = await startBotConnection(deps.connect(), c.get('adminUserId')!)

    bindBrowser(c, started.binding)

    return c.redirect(started.authorizeUrl, 303)
  })

  return admin
}
