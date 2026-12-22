import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import { requestEmailOtp, verifyEmailOtp } from '@/lib/email-otp'
import { AppError } from '@/lib/errors'
import { authenticateSession, getNuphosUserById } from '@/lib/identity/auth'
import { isMfaEnabled } from '@/lib/identity/mfa'
import { createMfaChallenge, verifyMfaChallenge } from '@/lib/identity/mfa-challenge'
import { revokeUserSession } from '@/lib/identity/sessions'
import { FIRST_TOUCH_COOKIE, recordSignupSource } from '@/lib/identity/signup-source'
import { providerName, providerSettings, SOCIAL_PROVIDERS } from '@/lib/identity/social'
import { issueSession } from '@/lib/identity/start-session'
import { logEvent } from '@/lib/observability'
import { clientIp, signInSource } from '@/lib/request-origin'

import { choicesOf } from './bots'
import { connectionViews } from './connections'
import { DURATIONS, MANAGE_PATH, MAX_BOTS } from './contract'
import { callerOverLimit } from './limits'
import { returnTo } from './oauth'
import {
  afterSignIn,
  choicePage,
  connectionsPage,
  messagePage,
  pageHeaders,
  pageLanguage,
  signInPage,
} from './pages'
import {
  closeRequest,
  endConnection,
  findExternalClient,
  findRequest,
  issueCode,
  takeBackCode,
} from './store'

import type { Duration, ExternalMcpDeps } from './contract'
import type { Asker, SignInStep } from './pages'
import type { NuphosUser } from '@/lib/identity'
import type { Context, Hono, MiddlewareHandler } from 'hono'

const SESSION_COOKIE = '__Host-nuphos-social'

async function signedIn(c: Context) {
  const token = getCookie(c, SESSION_COOKIE)

  return token ? await authenticateSession(token) : null
}
const signedInUser = async (c: Context) => (await signedIn(c))?.user ?? null

/**
 * The session cookie is SameSite=Lax, so another site's form never carries it; Sec-Fetch-Site also
 * refuses a page on another host of the same site. As in `routes/device-approval.ts`.
 */
const fromThisPage: MiddlewareHandler = async (c, next) => {
  const site = c.req.header('Sec-Fetch-Site')

  if (site && site !== 'same-origin') {
    pageHeaders(c)

    return c.html(messagePage(pageLanguage(c), 'invalid'), 403)
  }
  await next()
}

async function offeredProviders() {
  const offered = await Promise.all(
    SOCIAL_PROVIDERS.map((id) =>
      providerSettings(id).then(
        () => [{ id, name: providerName(id) }],
        () => [],
      ),
    ),
  )

  return offered.flat()
}

async function askerOf(handle: string): Promise<Asker | null> {
  const request = handle ? await findRequest(handle) : null
  const client = request && (await findExternalClient(request.clientId))

  return client ? { handle, name: client.name, redirectUri: request.redirectUri } : null
}

const fields = async (c: Context) => {
  const form = await c.req.parseBody({ all: true })
  const all = (name: string) =>
    [form[name]].flat().filter((value): value is string => typeof value === 'string')

  return { all, one: (name: string) => all(name)[0] ?? '' }
}

async function openSession(c: Context, user: NuphosUser, handle: string) {
  const { token } = await issueSession(c, user)

  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60,
  })

  return c.redirect(afterSignIn(handle), 303)
}

export function registerBrowser(app: Hono, deps: ExternalMcpDeps) {
  const showSignIn = async (
    c: Context,
    asker: Asker | null,
    state: SignInStep,
    status: 200 | 400 = 200,
  ) => {
    pageHeaders(c)
    const switching = c.req.query('switch') === '1'

    return c.html(
      signInPage(pageLanguage(c), { asker, state, switching, providers: await offeredProviders() }),
      status,
    )
  }
  const invalid = (c: Context) => {
    pageHeaders(c)

    return c.html(messagePage(pageLanguage(c), 'invalid'), 400)
  }

  app.post('/sign-in', fromThisPage, async (c) => {
    pageHeaders(c)
    if (await callerOverLimit(c, 'sign-in', 60, 3600))
      return c.html(messagePage(pageLanguage(c), 'tooMany'), 429)
    const { one } = await fields(c)
    const handle = one('request')
    const asker = await askerOf(handle)

    // A new connection needs its request; without one this is the way to the connected apps.
    if (handle && !(asker && deps.available())) return invalid(c)
    const mfaToken = one('mfa_token')

    if (mfaToken) {
      try {
        const { userId } = await verifyMfaChallenge(mfaToken, one('mfa_code'))
        const user = await getNuphosUserById(userId)

        return user ? await openSession(c, user, handle) : invalid(c)
      } catch (error) {
        if (!(error instanceof AppError)) throw error

        return showSignIn(c, asker, { step: 'mfa', mfaToken, error: 'mfaError' }, 400)
      }
    }
    const email = one('email').trim()
    const code = one('code').trim()

    if (!email) return showSignIn(c, asker, { step: 'email' }, 400)
    if (!code) {
      // The page says the same whatever happens, so it never tells which addresses have accounts.
      await requestEmailOtp(email, clientIp(c), signInSource(c)).catch((error: unknown) => {
        if (!(error instanceof AppError)) throw error
      })

      return showSignIn(c, asker, { step: 'code', email })
    }
    try {
      const user = await verifyEmailOtp(email, code)

      await recordSignupSource(user, 'oauth', getCookie(c, FIRST_TOUCH_COOKIE))
      if (await isMfaEnabled(user.id))
        return await showSignIn(c, asker, {
          step: 'mfa',
          mfaToken: await createMfaChallenge(user.id),
        })

      return await openSession(c, user, handle)
    } catch (error) {
      if (!(error instanceof AppError)) throw error

      return showSignIn(c, asker, { step: 'code', email, error: 'codeError' }, 400)
    }
  })

  app.get('/consent', async (c) => {
    const asker = deps.available() ? await askerOf(c.req.query('request') ?? '') : null

    if (!asker) return invalid(c)
    const user = c.req.query('switch') === '1' ? null : await signedInUser(c)

    if (!user) return showSignIn(c, asker, { step: 'email' })
    pageHeaders(c, asker.redirectUri)

    return c.html(
      choicePage(pageLanguage(c, user.language), {
        asker,
        user,
        ...(await choicesOf(user.id)),
        teamId: c.req.query('team'),
      }),
    )
  })

  app.post('/consent', fromThisPage, async (c) => {
    const { all, one } = await fields(c)
    const handle = one('request')
    const asker = deps.available() ? await askerOf(handle) : null

    if (!asker) return invalid(c)
    const user = await signedInUser(c)

    // The answer counts only for the account the page named, not one signed in since.
    if (!user || user.id !== one('account')) return showSignIn(c, asker, { step: 'email' }, 400)
    pageHeaders(c, asker.redirectUri)
    if (one('decision') !== 'allow') {
      const denied = await closeRequest(handle)

      return denied
        ? c.redirect(returnTo(deps, denied, { error: 'access_denied' }), 303)
        : invalid(c)
    }
    const { closing, teams } = await choicesOf(user.id)
    const team = teams.find(({ id }) => id === one('team'))
    const own = new Set(team?.bots.map(({ id }) => id))
    const botIds = [...new Set(all('bot'))]
    const duration = one('duration')
    const complete =
      botIds.length > 0 &&
      botIds.length <= MAX_BOTS &&
      botIds.every((id) => own.has(id)) &&
      Object.hasOwn(DURATIONS, duration)

    if (!team || !complete)
      return c.html(
        choicePage(pageLanguage(c, user.language), {
          asker,
          user,
          closing,
          teams,
          teamId: team?.id,
          error: 'missing',
        }),
        400,
      )
    const request = await closeRequest(handle)

    if (!request) return invalid(c)
    const code = await issueCode(
      request,
      { userId: user.id, teamId: team.id, botIds, durationMs: DURATIONS[duration as Duration] },
      asker.name,
    )

    // Signed out everywhere while this was being answered: the permission goes too.
    if (!(await signedInUser(c))) {
      await takeBackCode(code)

      return invalid(c)
    }

    return c.redirect(returnTo(deps, request, { code }), 303)
  })

  app.post('/sign-out', fromThisPage, async (c) => {
    const current = await signedIn(c)

    if (current?.sessionId) await revokeUserSession(current.user.id, current.sessionId)
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true })

    return c.redirect(MANAGE_PATH, 303)
  })

  app.get('/manage', async (c) => {
    const user = c.req.query('switch') === '1' ? null : await signedInUser(c)

    if (!user) return showSignIn(c, null, { step: 'email' })
    pageHeaders(c)

    return c.html(
      connectionsPage(pageLanguage(c, user.language), user.email, await connectionViews(user.id)),
    )
  })

  app.post('/manage', fromThisPage, async (c) => {
    const user = await signedInUser(c)

    if (!user) return showSignIn(c, null, { step: 'email' }, 400)
    const { one } = await fields(c)

    if (await endConnection(one('connection'), user.id))
      logEvent('info', 'external_mcp.revoked', { user_id: user.id })

    return c.redirect(MANAGE_PATH, 303)
  })
}
