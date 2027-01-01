// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from 'bun:test'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'

import { Hono } from 'hono'
import { MongoServerError } from 'mongodb'

import { config } from '@/config'
import { sealers } from '@/lib/byos/secrets'
import { issueEmailOtpCode, verifyEmailOtp } from '@/lib/email-otp'
import { errorHandler } from '@/lib/errors'
import { authenticateToken, signNuphosToken } from '@/lib/identity/auth'
import { startDeviceLogin } from '@/lib/identity/device-login'
import { base32Encode, totpCode } from '@/lib/identity/mfa-codes'
import { createUserSession, revokeUserSession } from '@/lib/identity/sessions'
import { signInSocial } from '@/lib/identity/social'
import { applePostedName } from '@/mexerica/apple-name'
import { registerNativeSession, redeemNativeSession } from '@/lib/native-auth'
import { useDb } from '@/lib/test/doubles/db'
import { useEmail } from '@/lib/test/doubles/email'
import { useDownloadHandoffRateLimit } from '@/lib/test/doubles/download-handoff-rate-limit'
import { completeGoogleLink, startGoogleLink } from '@/mexerica/google-link'
import { auth } from '@/routes/auth'
import { socialAuth } from '@/routes/auth-social'
import { createCliAuthRoutes } from '@/routes/cli-auth'
import { createDeviceApproval } from '@/routes/device-approval'

type Doc = Record<string, unknown>
const app = new Hono().onError(errorHandler).route('/', socialAuth)
const nativeApp = new Hono().onError(errorHandler).route('/auth', auth)
const docs = new Map<string, Doc[]>()
const matches = (doc: Doc, filter: Doc) =>
  Object.entries(filter).every(([key, value]) => {
    if (value && typeof value === 'object' && '$gt' in value)
      return doc[key] instanceof Date && doc[key].getTime() > (value.$gt as Date).getTime()
    if (value && typeof value === 'object' && '$exists' in value)
      return (doc[key] !== undefined) === value.$exists
    if (value && typeof value === 'object' && '$lt' in value)
      return doc[key] instanceof Date && doc[key].getTime() < (value.$lt as Date).getTime()
    if (value && typeof value === 'object' && '$lte' in value)
      return typeof doc[key] === 'number' && doc[key] <= (value.$lte as number)

    return String(doc[key]) === String(value)
  })

useDb({
  db: () => ({
    collection: (name: string) => ({
      createIndex: async () => 'index',
      findOne: async (filter: Doc) =>
        (docs.get(name) ?? []).find((doc) => matches(doc, filter)) ?? null,
      find: (filter: Doc) => ({
        limit: () => ({
          toArray: async () => (docs.get(name) ?? []).filter((doc) => matches(doc, filter)),
        }),
      }),
      updateOne: async (filter: Doc, update: { $set: Doc }, options?: { upsert?: boolean }) => {
        if (name !== 'email_otps') return { modifiedCount: 1 }
        const list = docs.get(name) ?? []
        const doc = list.find((item) => matches(item, filter))

        if (doc) Object.assign(doc, update.$set)
        else if (options?.upsert) {
          if (list.some((item) => item.email === filter.email))
            throw new MongoServerError({ code: 11000 })
          docs.set(name, [...list, { email: filter.email, ...update.$set }])
        }

        return { modifiedCount: 1 }
      },
      deleteOne: async (filter: Doc) => {
        const list = docs.get(name) ?? []
        const index = list.findIndex((doc) => matches(doc, filter))

        if (index < 0) return { deletedCount: 0 }
        list.splice(index, 1)

        return { deletedCount: 1 }
      },
      deleteMany: async (filter: Doc) => {
        docs.set(
          name,
          (docs.get(name) ?? []).filter((doc) => !matches(doc, filter)),
        )
      },
      insertOne: async (doc: Doc) => {
        if (!docs.has(name)) {
          docs.set(name, [])
        }
        docs.get(name)?.push(doc)
      },
      findOneAndUpdate: async (
        filter: Doc,
        update: { $set?: Doc; $inc?: Record<string, number> },
      ) => {
        const doc = (docs.get(name) ?? []).find((item) => matches(item, filter))

        if (!doc) return null
        Object.assign(doc, update.$set)
        for (const [key, amount] of Object.entries(update.$inc ?? {}))
          doc[key] = Number(doc[key] ?? 0) + amount

        return doc
      },
      findOneAndDelete: async (filter: Doc) => {
        const list = docs.get(name) ?? []
        const index = list.findIndex((doc) => matches(doc, filter))

        return index < 0 ? null : list.splice(index, 1)[0]
      },
    }),
  }),
})
let emailAvailable = false
const receivedMail: { to: string; text: string }[] = []

useEmail({
  isEmailConfigured: () => emailAvailable,
  sendEmail: async (message) => {
    receivedMail.push(message)
  },
})
useDownloadHandoffRateLimit({ consumePairQuota: async () => 'allowed' })

beforeEach(() => {
  docs.clear()
  receivedMail.length = 0
  emailAvailable = false
  config.auth.apple.clientId = undefined
  config.auth.oidc.issuer = undefined
  config.auth.google.clientId = 'test-client'
  config.auth.google.clientSecret = 'test-secret'
})
function expectBrowserBrand(html: string, title: string) {
  expect(html).toContain('<html lang="pt-BR">')
  expect(html).toContain(`<title>${title}</title>`)
  expect(html).not.toMatch(/nuphos|https?:\/\//i)
}

test('provider chooser offers only configured providers without reflecting arbitrary handles', async () => {
  const response = await app.request('/login')

  expect(response.status).toBe(200)
  expect(response.headers.get('x-nuphos-social-login')).toBe('1')
  expect(response.headers.get('x-mexerica-social-login')).toBe('1')
  expect(response.headers.get('x-mexerica-social-providers')).toBe('google')
  expect(response.headers.get('x-nuphos-social-providers')).toBe('google')
  const html = await response.text()

  expectBrowserBrand(html, 'Entrar no Mexerica')
  expect(html).toContain('Continuar com Google')
  expect(html).not.toContain('Continuar com Apple')
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect((await app.request('/login?handle=%3Cscript%3E')).status).toBe(400)

  Object.assign(config.auth.apple, {
    clientId: 'test-apple',
    teamId: 'TEAM',
    keyId: 'KEY',
    privateKey: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
      format: 'pem',
      type: 'pkcs8',
    }),
  })
  const withApple = await app.request('/login')

  expect(withApple.headers.get('x-nuphos-social-providers')).toBe('google,apple')
  expect(await withApple.text()).toContain('Continuar com Apple')
})
test('chooser is unavailable until a provider is configured', async () => {
  config.auth.google.clientId = undefined
  const response = await app.request('/login')

  expect(response.status).toBe(503)
  expect(response.headers.get('x-nuphos-social-login')).toBeNull()
})
test('browser correlation cookie is required; cancellation consumes state once', async () => {
  const start = await app.request('/google/start')

  expect(start.status).toBe(302)
  const url = new URL(start.headers.get('location')!)
  const state = url.searchParams.get('state')!

  expect(url.searchParams.get('nonce')).toBeTruthy()
  expect(start.headers.get('set-cookie')).toContain('HttpOnly')
  const callback = `/google/callback?state=${state}&error=access_denied`

  expect((await app.request(callback)).status).toBe(400)
  const headers = { cookie: `__Host-nuphos-oauth=${state}` }

  expect((await app.request(callback, { headers })).status).toBe(401)
  expect((await app.request(callback, { headers })).status).toBe(400)
})
test('a replayed callback shows a readable page with a way back, not raw JSON', async () => {
  const start = await app.request('/google/start')
  const state = new URL(start.headers.get('location')!).searchParams.get('state')!
  const callback = `/google/callback?state=${state}&error=access_denied`
  const headers = { cookie: `__Host-nuphos-oauth=${state}` }

  await app.request(callback, { headers })
  const replay = await app.request(callback, { headers })
  const body = await replay.text()

  expect(replay.status).toBe(400)
  expect(replay.headers.get('content-type')).toContain('text/html')
  expect(body).toContain('A entrada expirou. Tente de novo.')
  expect(body).toContain('href="/auth/social/login"')
  expect(body).toContain('href="mexerica://google-callback"')
  expect(body).not.toContain('invalid_state')
})

test('start keeps the first-touch cookie, which a cross-site POST callback would not carry', async () => {
  const firstTouch = JSON.stringify({ channel: 'x' })

  await app.request('/google/start', {
    headers: { cookie: `nuphos_first_touch=${encodeURIComponent(firstTouch)}` },
  })

  expect(docs.get('social_auth_attempts')?.[0]?.firstTouch).toBe(firstTouch)
})
test('state cannot be moved to another provider or used after expiry', async () => {
  const start = await app.request('/google/start')
  const state = new URL(start.headers.get('location')!).searchParams.get('state')!
  const headers = { cookie: `__Host-nuphos-oauth=${state}` }

  expect((await app.request(`/apple/callback?state=${state}&code=x`, { headers })).status).toBe(400)
  docs.get('social_auth_attempts')![0]!.expiresAt = new Date(0)
  expect((await app.request(`/google/callback?state=${state}&code=x`, { headers })).status).toBe(
    400,
  )
})
test('Apple private relay sign-up is keyed by subject on subsequent logins', async () => {
  const first = await signInSocial('apple', {
    sub: 'apple-sub',
    email: 'relay@privaterelay.appleid.com',
    email_verified: 'true',
  })

  expect((await signInSocial('apple', { sub: 'apple-sub' })).user.id).toBe(first.user.id)
})
test('Apple names a new account with the name it posts, and never renames it afterwards', async () => {
  const email = 'hidden@privaterelay.appleid.com'
  const posted = (firstName: string) =>
    JSON.stringify({ name: { firstName, lastName: 'Souza' }, email })

  await linkCallback({ provider: 'apple', email, postedUser: posted('Ana') })
  await linkCallback({ provider: 'apple', email, postedUser: posted('Bia') })
  expect(docs.get('users')?.map((user) => user.name)).toEqual(['Ana Souza'])
})
test('a missing or broken Apple name still creates the account', async () => {
  for (const user of [undefined, 'x', 'null', '{}', '{"name":{"firstName":1}}', '{"name":null}'])
    expect(applePostedName(user)).toBeUndefined()
  expect(applePostedName(JSON.stringify({ name: { firstName: 'a'.repeat(101) } }))).toBeUndefined()
  expect(applePostedName(JSON.stringify({ name: { firstName: ' Ana\n' } }))).toBe('Ana')
  const email = 'hidden@privaterelay.appleid.com'

  await linkCallback({ provider: 'apple', email, postedUser: 'x' })
  expect(docs.get('users')?.[0]?.name).toBe(email)
})
test('same email does not silently link accounts', async () => {
  await signInSocial('google', {
    sub: 'google-sub',
    email: 'person@gmail.com',
    email_verified: true,
  })
  await expect(
    signInSocial('apple', { sub: 'apple-sub', email: 'person@gmail.com', email_verified: true }),
  ).rejects.toThrow('existing account')
})
test('new OIDC identities require confirmation and existing OIDC identities still sign in', async () => {
  const existing = await signInSocial('google', {
    sub: 'google-sub',
    email: 'person@gmail.com',
    email_verified: true,
  })

  await expect(
    signInSocial('oidc', {
      sub: 'logto-sub',
      email: 'Person@gmail.com',
      email_verified: true,
    }),
  ).rejects.toMatchObject({ code: 'account_exists' })

  expect(docs.get('users')![0]!.oidcID).toBeUndefined()
  docs.get('users')![0]!.oidcID = 'logto-sub'
  expect((await signInSocial('oidc', { sub: 'logto-sub' })).user.id).toBe(existing.user.id)
  await expect(
    signInSocial('oidc', { sub: 'other-sub', email: 'person@gmail.com', email_verified: true }),
  ).rejects.toThrow('existing account')
  await expect(
    signInSocial('oidc', { sub: 'new-sub', email: 'new@example.com', email_verified: false }),
  ).rejects.toThrow()
})
test('chooser names the OIDC provider', async () => {
  Object.assign(config.auth.oidc, {
    issuer: 'https://sso.example.test/oidc',
    clientId: 'c',
    clientSecret: 's',
    name: 'Logto <SSO>',
  })
  globalThis.fetch = (async (_url: unknown) =>
    Response.json({
      issuer: 'https://sso.example.test/oidc',
      authorization_endpoint: 'https://sso.example.test/oidc/auth',
      token_endpoint: 'https://sso.example.test/oidc/token',
      jwks_uri: 'https://sso.example.test/oidc/jwks',
    })) as typeof fetch
  const response = await app.request('/login')

  expect(response.headers.get('x-nuphos-social-providers')).toBe('google,oidc')
  expect(response.headers.get('x-nuphos-social-oidc-name')).toBe('Logto <SSO>')
  expect(await response.text()).toContain('Continuar com Logto &#60;SSO&#62;')
  const start = new URL((await app.request('/oidc/start')).headers.get('location')!)

  expect(start.origin + start.pathname).toBe('https://sso.example.test/oidc/auth')
  expect(start.searchParams.get('redirect_uri')).toEndWith('/auth/social/oidc/callback')
})
test('unverified email cannot create an account', async () => {
  await expect(
    signInSocial('apple', { sub: 'apple-sub', email: 'person@gmail.com', email_verified: false }),
  ).rejects.toThrow()
})

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

const linkEmail = 'account@gmail.com'
const verifier = 'v'.repeat(43)
const loopback = 'http://127.0.0.1:39121/callback'

async function linkRegistration(redirectUri = 'mexerica://google-callback') {
  return registerNativeSession({
    redirectUri,
    codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
    codeChallengeMethod: 'S256',
    clientState: 'test-client-state',
  })
}

function configureTestApple() {
  Object.assign(config.auth.apple, {
    clientId: 'test-client',
    teamId: 'TEAM',
    keyId: 'KEY',
    privateKey: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
      format: 'pem',
      type: 'pkcs8',
    }),
  })
}

async function linkCallback(
  options: {
    handle?: string
    optIn?: boolean
    verified?: boolean
    language?: string
    provider?: 'google' | 'apple'
    next?: string
    email?: string
    postedUser?: string
  } = {},
) {
  const provider = options.provider ?? 'google'
  const url = new URL(`https://example.test/${provider}/start`)

  if (provider === 'apple' && !config.auth.apple.clientId) configureTestApple()
  if (options.handle) url.searchParams.set('handle', options.handle)
  if (options.optIn) url.searchParams.set('confirm_link', '1')
  if (options.next) url.searchParams.set('next', options.next)
  const start = await app.request(`${url.pathname}${url.search}`)
  const authorization = new URL(start.headers.get('location')!)
  const state = authorization.searchParams.get('state')!
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const kid = state
  const payload = {
    iss: provider === 'apple' ? 'https://appleid.apple.com' : 'https://accounts.google.com',
    aud: 'test-client',
    sub: 'new-provider-subject',
    email: options.email ?? linkEmail,
    email_verified: options.verified ?? true,
    nonce: authorization.searchParams.get('nonce'),
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 300,
  }
  const unsigned = `${Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`
  const token = `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), rsa.privateKey).toString('base64url')}`

  globalThis.fetch = (async (address: unknown) =>
    Response.json(
      String(address).endsWith('/token')
        ? { id_token: token }
        : { keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid, alg: 'RS256' }] },
    )) as typeof fetch
  const form = new URLSearchParams({ state, code: 'provider-code' })

  if (options.postedUser) form.set('user', options.postedUser)
  const headers = {
    cookie: `__Host-nuphos-oauth=${state}`,
    'accept-language': options.language ?? 'pt-BR',
  }
  const response =
    provider === 'apple'
      ? await app.request('/apple/callback', { method: 'POST', headers, body: form })
      : await app.request(`/google/callback?${form.toString()}`, { headers })

  return {
    response,
    cookie: socialLinkCookie(response),
    code: receivedMail.at(-1)?.text.match(/\b\d{6}\b/)?.[0] ?? '',
  }
}

function socialLinkCookie(response: Response) {
  return (
    response.headers
      .getSetCookie()
      .find((item) => item.startsWith('__Host-mexerica-social-link='))
      ?.split(';')[0] ?? ''
  )
}

async function confirmLink(cookie: string, code: string, site = 'same-origin') {
  return app.request('/confirm-link', {
    method: 'POST',
    headers: { cookie, 'sec-fetch-site': site },
    body: new URLSearchParams({ code }),
  })
}

function returnLink(cookie: string, site = 'same-origin') {
  return app.request('/confirm-link/return', { headers: { cookie, 'sec-fetch-site': site } })
}

async function existingLinkAccount() {
  emailAvailable = true

  return (
    await signInSocial('apple', { sub: 'existing-apple', email: linkEmail, email_verified: true })
  ).user
}

function postAppleLink(step: 'start' | 'complete', session: string, input: unknown) {
  return app.request(`/account-links/apple/${step}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${session}`, 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
}

async function startAppleLinkFromApp() {
  emailAvailable = true
  configureTestApple()
  const { user } = await signInSocial('google', {
    sub: 'existing-google',
    email: linkEmail,
    email_verified: true,
  })
  const account = docs.get('users')?.[0]

  if (!account) throw new Error('Expected the existing account')
  account.mfa = { enabledAt: new Date() }
  const session = await createUserSession(user.id)
  const { handle } = await linkRegistration(loopback)

  expect((await postAppleLink('start', session, { handle })).status).toBe(200)

  return { user, handle, session }
}

test('confirmed social link opens the existing browser session and the code cannot be reused', async () => {
  const user = await existingLinkAccount()
  const { response, cookie, code } = await linkCallback({ language: 'es-ES,en;q=0.8' })

  expect(response.status).toBe(200)
  expect(await response.text()).toContain('Confirma tu correo electrónico')
  expect(receivedMail.map(({ to }) => to)).toEqual([linkEmail])
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(cookie).toBeTruthy()
  expect(code).toMatch(/^\d{6}$/)
  expect(docs.get('users')?.[0]?.googleID).toBeUndefined()
  expect(docs.get('user_sessions') ?? []).toHaveLength(0)
  await expect(verifyEmailOtp(linkEmail, code)).rejects.toMatchObject({ code: 'otp_invalid' })
  const wrong = code === '000000' ? '000001' : '000000'

  expect((await confirmLink(cookie, wrong)).status).toBe(400)
  expect(docs.get('users')?.[0]?.googleID).toBeUndefined()
  const confirmed = await confirmLink(cookie, code)

  expect(confirmed.status).toBe(200)
  expect(
    confirmed.headers.getSetCookie().some((item) => item.startsWith('__Host-nuphos-social=nus_')),
  ).toBe(true)
  expect((await signInSocial('google', { sub: 'new-provider-subject' })).user.id).toBe(user.id)
  expect((await confirmLink(cookie, code)).status).toBe(400)
  expect(docs.get('user_sessions')).toHaveLength(1)
})

test('expired and locked link confirmations do not connect a provider', async () => {
  await existingLinkAccount()
  const pending = await linkCallback()
  const [doc] = docs.get('mexerica_social_link_confirmations')!

  if (!doc) throw new Error('Expected a pending confirmation')
  const expiry = doc.expiresAt

  doc.expiresAt = new Date(0)
  expect((await confirmLink(pending.cookie, pending.code)).status).toBe(400)
  doc.expiresAt = expiry
  const loginCode = await issueEmailOtpCode(linkEmail)
  let wrong = '000000'

  while (wrong === pending.code || wrong === loginCode)
    wrong = String(Number(wrong) + 1).padStart(6, '0')
  for (let index = 0; index < 5; index++) {
    expect((await confirmLink(pending.cookie, wrong)).status).toBe(400)
  }
  expect((await confirmLink(pending.cookie, pending.code)).status).toBe(429)
  expect(docs.get('users')?.[0]?.googleID).toBeUndefined()
  expect(docs.get('user_sessions') ?? []).toHaveLength(0)
  expect((await verifyEmailOtp(linkEmail, loginCode)).email).toBe(linkEmail)
})

test('an unverified provider email does not offer confirmation', async () => {
  await existingLinkAccount()
  const { response, cookie } = await linkCallback({ verified: false })

  expect(response.status).toBe(401)
  expect(cookie).toBe('')
  expect(receivedMail).toHaveLength(0)
  expect(docs.get('users')?.[0]?.googleID).toBeUndefined()
})

test('a second link request during cooldown shows retry guidance and keeps the first valid', async () => {
  await existingLinkAccount()
  const first = await linkCallback()
  const second = await linkCallback({ language: 'en' })

  expect(second.response.status).toBe(429)
  expect(await second.response.text()).toContain('Wait before requesting another code.')
  expect(second.cookie).toBe('')
  expect(receivedMail).toHaveLength(1)
  expect((await confirmLink(first.cookie, first.code)).status).toBe(200)
})

test('a settings link during cooldown shows the same localized retry guidance', async () => {
  const user = await existingLinkAccount()
  const browser = await linkCallback()
  const { handle } = await linkRegistration()

  await startGoogleLink(user.id, 'account-session', handle)
  const retry = await linkCallback({ handle, language: 'en' })

  expect(retry.response.status).toBe(429)
  expect(await retry.response.text()).toContain('Wait before requesting another code.')
  expect(receivedMail).toHaveLength(1)
  expect((await confirmLink(browser.cookie, browser.code)).status).toBe(200)
})

test('confirming a link does not skip the account’s second factor', async () => {
  const user = await existingLinkAccount()
  const account = docs.get('users')?.[0]

  if (!account) throw new Error('Expected the existing account')
  account.mfa = { enabledAt: new Date() }
  const pending = await linkCallback()
  const confirmation = await confirmLink(pending.cookie, pending.code)

  expect(confirmation.status).toBe(401)
  expect(await confirmation.text()).toContain('name="linked" value="1"')
  expect(
    confirmation.headers.getSetCookie().some((item) => item.startsWith('__Host-nuphos-social=')),
  ).toBe(false)
  expect(docs.get('user_sessions') ?? []).toHaveLength(0)
  expect((await signInSocial('google', { sub: 'new-provider-subject' })).user.id).toBe(user.id)
})

test('a browser sign-in on an account with two factors asks for the second one', async () => {
  await signInSocial('google', {
    sub: 'new-provider-subject',
    email: linkEmail,
    email_verified: true,
  })
  const account = docs.get('users')?.[0]

  if (!account) throw new Error('Expected the existing account')
  account.mfa = { enabledAt: new Date() }
  const { response } = await linkCallback({ next: '/mexerica/oauth/manage' })
  const body = await response.text()

  expect(response.status).toBe(401)
  expect(body).toContain('action="/auth/social/second-factor"')
  expect(body).toContain('name="next" value="/mexerica/oauth/manage"')
  expect(response.headers.getSetCookie().join()).not.toContain('__Host-nuphos-social=')
  expect(docs.get('user_sessions') ?? []).toHaveLength(0)
})

test('a failure on the way back to one of our pages says what to do and returns there', async () => {
  const warned = spyOn(console, 'warn').mockImplementation(() => null)

  try {
    const unverified = await linkCallback({ next: '/mexerica/oauth/manage', verified: false })
    const start = await app.request('/google/start?next=/mexerica/oauth/manage')
    const state = new URL(start.headers.get('location')!).searchParams.get('state')!
    const cancelled = await app.request(`/google/callback?state=${state}&error=access_denied`, {
      headers: { cookie: `__Host-nuphos-oauth=${state}`, 'accept-language': 'en' },
    })
    const pages = [await unverified.response.text(), await cancelled.text()]
    const logged = warned.mock.calls.map(([line]) => String(line)).join('\n')

    expect([unverified.response.status, cancelled.status]).toEqual([401, 401])
    expect(pages[0]).toContain('use o código enviado ao seu e-mail')
    expect(pages[1]).toContain('The sign-in was cancelled')
    for (const page of pages) expect(page).toContain('href="/mexerica/oauth/manage"')
    expect(logged).toContain('"reason":"email_required"')
    expect(logged).toContain('"reason":"sign_in_cancelled"')
    expect(logged).not.toContain(linkEmail)
  } finally {
    warned.mockRestore()
  }
})

test('a failure on the way back to the terminal approval never points at the email code it lacks', async () => {
  const warned = spyOn(console, 'warn').mockImplementation(() => null)

  try {
    const { response } = await linkCallback({
      next: '/auth/social/device?code=X',
      verified: false,
    })
    const page = await response.text()

    expect(response.status).toBe(401)
    expect(page).toContain('nas Configurações')
    expect(page).toContain('<bdi>Google</bdi>')
    expect(page).not.toContain('e-mail')
    expect(page).toContain('href="/auth/social/device?code=X"')
  } finally {
    warned.mockRestore()
  }
})

test('a malformed return address is dropped', async () => {
  const start = await app.request(`/google/start?next=${encodeURIComponent('http://[')}`)

  expect(start.status).toBe(302)
})

test('a provider identity connected to another account before confirmation is refused', async () => {
  await existingLinkAccount()
  const pending = await linkCallback()
  const other = await signInSocial('google', {
    sub: 'new-provider-subject',
    email: 'other@gmail.com',
    email_verified: true,
  })

  expect((await confirmLink(pending.cookie, pending.code)).status).toBe(400)
  expect(docs.get('users')?.[0]?.googleID).toBeUndefined()
  expect((await signInSocial('google', { sub: 'new-provider-subject' })).user.id).toBe(
    other.user.id,
  )
})

test('old native clients keep the Apple account-exists callback', async () => {
  emailAvailable = true
  await signInSocial('google', {
    sub: 'existing-google',
    email: linkEmail,
    email_verified: true,
  })

  expect((await app.request('/login')).headers.get('X-Mexerica-Social-Link-Code')).toBe('1')
  const old = await linkRegistration()
  const rejected = await linkCallback({ handle: old.handle, provider: 'apple' })

  expect(new URL(rejected.response.headers.get('location')!).searchParams.get('error')).toBe(
    'account_exists',
  )
  expect(receivedMail).toHaveLength(0)
})

const nativePost = (path: string, input: unknown) =>
  nativeApp.request(`/auth/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })

const nativeSignInCases = [
  ['apple', 'mexerica://google-callback', true],
  ['google', loopback, false],
] as const

for (const [provider, redirect, mfa] of nativeSignInCases) {
  test(`native ${provider} confirmation returns to the original app and preserves sign-in factors`, async () => {
    emailAvailable = true
    const existing = provider === 'apple' ? 'google' : 'apple'
    const { user } = await signInSocial(existing, {
      sub: 'existing-provider',
      email: linkEmail,
      email_verified: true,
    })
    const totp = Buffer.alloc(20, 3)
    const originalKey = process.env.LINODE_BYOK_ENCRYPTION_KEY

    process.env.LINODE_BYOK_ENCRYPTION_KEY = 'a'.repeat(64)
    try {
      if (mfa) {
        const account = docs.get('users')?.[0]

        if (!account) throw new Error('Expected the existing account')
        account.mfa = {
          enabledAt: new Date(),
          totp: sealers.mfa.seal(base32Encode(totp)),
          lastStep: 0,
          recoveryCodes: [],
        }
      }
      const { handle } = await linkRegistration(redirect)
      const pending = await linkCallback({ handle, provider, optIn: true })

      expect(pending.response.status).toBe(200)
      expect((await returnLink(pending.cookie)).status).toBe(400)
      const confirmed = await confirmLink(pending.cookie, pending.code)

      expect(confirmed.status).toBe(200)
      expect(confirmed.headers.get('content-security-policy')).toContain("form-action 'self'")
      expect(confirmed.headers.get('refresh')).toBe('0; url=/auth/social/confirm-link/return')
      const receipt = socialLinkCookie(confirmed)
      const returned = await returnLink(receipt)
      const target = new URL(returned.headers.get('location')!)

      expect(returned.status).toBe(302)
      expect(returned.headers.get('cache-control')).toBe('no-store')
      expect(returned.headers.get('referrer-policy')).toBe('no-referrer')
      expect(target.toString().split('?')[0]).toBe(redirect)
      expect(target.searchParams.get('state')).toBe('test-client-state')
      expect((await confirmLink(pending.cookie, pending.code)).status).toBe(400)
      expect((await returnLink(receipt)).headers.get('location')).toBe(target.toString())
      expect(docs.get('user_sessions') ?? []).toHaveLength(0)
      const input = { handle, codeVerifier: verifier, code: target.searchParams.get('code') }

      await expect(
        redeemNativeSession(handle, verifier, input.code, 'social-link'),
      ).rejects.toMatchObject({
        code: 'invalid_handle',
      })
      const first = await nativePost('native/session/redeem', input)
      let session = first

      if (mfa) {
        expect(first.status).toBe(401)
        const { error } = (await first.json()) as {
          error: { code: string; details: { mfaToken: string } }
        }

        expect(error.code).toBe('mfa_required')
        expect(docs.get('user_sessions') ?? []).toHaveLength(0)
        session = await nativePost('mfa/verify', {
          mfaToken: error.details.mfaToken,
          code: totpCode(totp, Math.floor(Date.now() / 30_000)),
        })
      }
      expect(session.status).toBe(200)
      expect(await session.json()).toMatchObject({ user: { id: user.id } })
      expect((await nativePost('native/session/redeem', input)).status).toBe(400)
      expect((await returnLink(receipt)).headers.get('location')).toBeNull()
      expect(docs.get('users')).toHaveLength(1)
      expect(docs.get('user_sessions')).toHaveLength(1)
      expect((await signInSocial(provider, { sub: 'new-provider-subject' })).user.id).toBe(user.id)
    } finally {
      if (originalKey === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
      else process.env.LINODE_BYOK_ENCRYPTION_KEY = originalKey
    }
  })
}

test('a signed-in settings link needs email confirmation and can only finish as a link', async () => {
  const user = await existingLinkAccount()
  const { handle } = await linkRegistration()

  await startGoogleLink(user.id, 'account-session', handle)
  const pending = await linkCallback({ handle })

  expect(docs.get('users')?.[0]?.googleID).toBeUndefined()
  await expect(
    completeGoogleLink(user.id, 'account-session', {
      handle,
      codeVerifier: verifier,
      code: pending.code,
    }),
  ).rejects.toMatchObject({ code: 'invalid_handle' })
  const response = await confirmLink(pending.cookie, pending.code)
  const returned = await returnLink(socialLinkCookie(response))
  const code = new URL(returned.headers.get('location')!).searchParams.get('code')

  expect(docs.get('users')?.[0]?.googleID).toBeUndefined()
  await expect(redeemNativeSession(handle, verifier, code)).rejects.toMatchObject({
    code: 'invalid_handle',
  })
  await expect(
    completeGoogleLink(user.id, 'account-session', { handle, codeVerifier: verifier, code }),
  ).resolves.toEqual({ linked: true })
  expect(docs.get('users')?.[0]?.googleID).toBe('new-provider-subject')
})

test('a repeated Apple confirmation from the signed-in app resumes the same handoff', async () => {
  const { user, handle, session } = await startAppleLinkFromApp()
  const otherSession = await createUserSession(user.id)
  const pending = await linkCallback({ provider: 'apple', handle })

  expect(pending.response.status).toBe(200)
  expect(receivedMail.map(({ to }) => to)).toEqual([linkEmail])
  expect((await confirmLink(pending.cookie, pending.code, 'cross-site')).status).toBe(403)
  const confirmed = await confirmLink(pending.cookie, pending.code)

  expect(confirmed.status).toBe(200)
  expect(confirmed.headers.get('location')).toBeNull()
  expect(confirmed.headers.get('refresh')).toBe('0; url=/auth/social/confirm-link/return')
  expect(confirmed.headers.get('content-security-policy')).toContain("form-action 'self'")
  const retryCookie = socialLinkCookie(confirmed)
  const setCookie = confirmed.headers.get('set-cookie') ?? ''
  const returned = await returnLink(retryCookie)
  const target = new URL(returned.headers.get('location')!)
  const retry = await confirmLink(retryCookie, pending.code)

  expect(returned.status).toBe(302)
  expect(retry.status).toBe(200)
  expect(retry.headers.get('refresh')).toBe(confirmed.headers.get('refresh'))
  expect((await returnLink(retryCookie)).headers.get('location')).toBe(target.toString())
  expect(await confirmed.text()).not.toContain(target.searchParams.get('code')!)
  expect(`${target.origin}${target.pathname}`).toBe(loopback)
  expect(target.searchParams.get('state')).toBe('test-client-state')
  expect(setCookie).toContain('Secure')
  expect(setCookie).toContain('HttpOnly')
  expect(setCookie).toContain('SameSite=Strict')
  expect(setCookie).toContain('Max-Age=60')
  expect(setCookie).not.toContain('Domain=')
  expect(retryCookie).not.toBe(pending.cookie)
  expect((await confirmLink('', pending.code)).status).toBe(400)
  expect((await confirmLink(pending.cookie, pending.code)).status).toBe(400)
  expect((await confirmLink(`${retryCookie}x`, pending.code)).status).toBe(400)
  expect((await confirmLink(retryCookie, pending.code, 'cross-site')).status).toBe(403)
  expect((await confirmLink(retryCookie, pending.code, 'same-site')).status).toBe(403)
  expect((await returnLink(retryCookie, 'same-site')).status).toBe(403)
  expect((await returnLink(pending.cookie)).status).toBe(400)
  expect(docs.get('users')?.[0]?.appleID).toBeUndefined()
  const input = { handle, codeVerifier: verifier, code: target.searchParams.get('code') }

  await expect(redeemNativeSession(handle, verifier, input.code)).rejects.toMatchObject({
    code: 'invalid_handle',
  })
  expect((await postAppleLink('complete', '', input)).status).toBe(401)
  expect((await postAppleLink('complete', otherSession, input)).status).toBe(403)
  const appSession = docs.get('user_sessions')?.[0]

  if (!appSession) throw new Error('Expected the app session')
  const verifiedAt = appSession.createdAt

  appSession.createdAt = new Date(Date.now() - 610_000)
  const stale = await postAppleLink('complete', session, input)

  appSession.createdAt = verifiedAt
  expect(stale.status).toBe(403)
  expect(await stale.json()).toMatchObject({
    error: { code: 'reauth_required', details: { method: 'mfa' } },
  })
  expect(
    (
      await postAppleLink('complete', session, {
        ...input,
        codeVerifier: 'w'.repeat(43),
      })
    ).status,
  ).toBe(400)
  const completed = await postAppleLink('complete', session, input)

  expect(completed.status).toBe(200)
  expect(await completed.json()).toEqual({ linked: true })
  const after = await returnLink(retryCookie)

  expect(after.status).toBe(200)
  expect(after.headers.get('location')).toBeNull()
  const page = await after.text()

  expect(page).toContain('Abrir o Mexerica')
  expect(page).not.toContain('Forma de entrar conectada')
  expect((await postAppleLink('complete', session, input)).status).toBe(403)
  expect(docs.get('users')).toHaveLength(1)
  expect(docs.get('users')?.[0]).toMatchObject({
    googleID: 'existing-google',
    appleID: 'new-provider-subject',
  })
  expect(docs.get('mexerica_google_links')).toMatchObject([{ kind: 'event', action: 'linked' }])
  expect(docs.get('native_auth_sessions')).toHaveLength(0)
  expect(docs.get('mexerica_social_link_confirmations')).toHaveLength(0)
  expect(docs.get('user_sessions')).toHaveLength(2)
  expect(receivedMail).toHaveLength(1)
})

test('a native link receipt fails closed without its key or after expiry', async () => {
  const { handle } = await startAppleLinkFromApp()
  const pending = await linkCallback({ provider: 'apple', handle })
  const confirmed = await confirmLink(pending.cookie, pending.code)
  const receipt = socialLinkCookie(confirmed)
  const secret = config.auth.jwtSecret
  const location = (await returnLink(receipt)).headers.get('location')

  expect(confirmed.status).toBe(200)
  expect(location).toBeTruthy()
  try {
    config.auth.jwtSecret = undefined
    expect((await confirmLink(receipt, pending.code)).status).toBe(400)
    expect((await returnLink(receipt)).status).toBe(400)
    config.auth.jwtSecret = 'another-test-key'
    expect((await confirmLink(receipt, pending.code)).status).toBe(400)
    config.auth.jwtSecret = secret
    expect((await returnLink(receipt)).headers.get('location')).toBe(location)
    setSystemTime(Date.now() + 61_000)
    expect((await confirmLink(receipt, pending.code)).status).toBe(400)
    expect((await returnLink(receipt)).status).toBe(400)
  } finally {
    config.auth.jwtSecret = secret
    setSystemTime()
  }
  expect(docs.get('users')?.[0]?.appleID).toBeUndefined()
  expect(docs.get('native_auth_sessions')).toMatchObject([{ status: 'ready' }])
})

test('a fresh link request retires the previous native handoff', async () => {
  const { handle, session } = await startAppleLinkFromApp()
  const pending = await linkCallback({ provider: 'apple', handle })
  const confirmed = await confirmLink(pending.cookie, pending.code)
  const receipt = socialLinkCookie(confirmed)
  const original = await returnLink(receipt)
  const fresh = await linkRegistration(loopback)

  expect((await postAppleLink('start', session, { handle: fresh.handle })).status).toBe(200)
  const retry = await returnLink(receipt)

  expect(retry.status).toBe(200)
  expect(retry.headers.get('location')).toBeNull()
  const blocked = await postAppleLink('complete', session, {
    handle: fresh.handle,
    codeVerifier: verifier,
    code: new URL(original.headers.get('location')!).searchParams.get('code'),
  })

  expect(blocked.status).toBe(400)
  expect(docs.get('users')?.[0]?.appleID).toBeUndefined()
})

test('a signed-in Apple link does not start without the provider key', async () => {
  const { session } = await startAppleLinkFromApp()
  const fresh = await linkRegistration(loopback)

  config.auth.apple.privateKey = undefined
  expect((await postAppleLink('start', session, { handle: fresh.handle })).status).toBe(503)
  expect(receivedMail).toHaveLength(0)
  expect(docs.get('users')?.[0]?.appleID).toBeUndefined()
})

test('an Apple relay address cannot connect to a signed-in account with a different email', async () => {
  const { handle } = await startAppleLinkFromApp()
  const { response } = await linkCallback({
    provider: 'apple',
    handle,
    email: 'private@privaterelay.appleid.com',
  })

  expect(response.status).toBe(302)
  expect(new URL(response.headers.get('location')!).searchParams.get('error')).toBe(
    'social_email_mismatch',
  )
  expect(receivedMail).toHaveLength(0)
  expect(docs.get('users')).toHaveLength(1)
  expect(docs.get('users')?.[0]?.appleID).toBeUndefined()
  expect(docs.get('native_auth_sessions')).toHaveLength(0)
  expect(docs.get('mexerica_google_links')).toHaveLength(0)
})

for (const native of [true, false]) {
  test(
    native
      ? 'native callback delivers a code bound to the original PKCE verifier'
      : 'browser callback creates a revocable session',
    async () => {
      const verifier = 'v'.repeat(43)
      const registration = await registerNativeSession({
        redirectUri: 'mexerica://google-callback',
        codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
        codeChallengeMethod: 'S256',
        clientState: 'ios-state',
      })
      const start = await app.request(
        native ? `/google/start?handle=${registration.handle}` : '/google/start',
      )
      const authorization = new URL(start.headers.get('location')!)
      const state = authorization.searchParams.get('state')!
      const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
      const kid = native ? 'native-integration-key' : 'browser-integration-key'
      const payload = {
        iss: 'https://accounts.google.com',
        aud: 'test-client',
        sub: 'native-subject',
        email: 'native@gmail.com',
        email_verified: true,
        nonce: authorization.searchParams.get('nonce'),
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 300,
      }
      const unsigned = `${Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`
      const token = `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), rsa.privateKey).toString('base64url')}`

      globalThis.fetch = (async (url: unknown) =>
        Response.json(
          String(url).endsWith('/token')
            ? { id_token: token }
            : { keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid, alg: 'RS256' }] },
        )) as typeof fetch
      const response = await app.request(`/google/callback?state=${state}&code=provider-code`, {
        headers: { cookie: `__Host-nuphos-oauth=${state}` },
      })

      if (!native) {
        expect(response.status).toBe(200)
        expectBrowserBrand(await response.text(), 'Você entrou no Mexerica')
        const cookie = response.headers
          .getSetCookie()
          .find((value) => value.startsWith('__Host-nuphos-social='))!
          .split(';')[0]!
        const sessionToken = cookie.slice(cookie.indexOf('=') + 1)

        expect(sessionToken.startsWith('nus_')).toBe(true)
        expect(response.headers.get('set-cookie')).toContain('HttpOnly')
        const identity = await authenticateToken(sessionToken)

        expect(identity?.sessionId).toBeTruthy()
        expect(identity?.user.email).toBe('native@gmail.com')
        expect((await app.request('/session', { headers: { cookie } })).status).toBe(200)
        await revokeUserSession(identity!.user.id, identity!.sessionId!)
        expect((await app.request('/session', { headers: { cookie } })).status).toBe(401)

        return
      }
      expect(docs.get('user_sessions') ?? []).toHaveLength(0)
      expect(response.status).toBe(302)
      const callback = new URL(response.headers.get('location')!)

      expect(callback.searchParams.get('state')).toBe('ios-state')
      expect(callback.searchParams.has('token')).toBe(false)
      const code = callback.searchParams.get('code')!

      await expect(redeemNativeSession(registration.handle, 'x'.repeat(43), code)).rejects.toThrow()
      expect((await redeemNativeSession(registration.handle, verifier, code)).user.email).toBe(
        'native@gmail.com',
      )
      await expect(redeemNativeSession(registration.handle, verifier, code)).rejects.toThrow()
    },
  )
}

test('device page asks for sign-in and returns to itself with the code', async () => {
  const response = await app.request('/device?code=abcd-efgh')
  const html = await response.text()

  expect(response.status).toBe(200)
  expectBrowserBrand(html, 'Aprovar entrada no Mexerica')
  expect(html).toContain(
    `google/start?next=${encodeURIComponent('/auth/social/device?code=abcd-efgh')}`,
  )
  await app.request(`/google/start?next=${encodeURIComponent('/auth/social/device?code=X')}`)
  await app.request(`/google/start?next=${encodeURIComponent('https://evil.example/')}`)
  await app.request(`/google/start?next=${encodeURIComponent('//evil.example/auth/social/device')}`)
  const attempts = docs.get('social_auth_attempts')!

  expect(attempts.map((a) => a.next)).toEqual(['/auth/social/device?code=X', undefined, undefined])
})
test('device approval refuses other origins and anonymous posts', async () => {
  const post = (headers: Record<string, string>) =>
    app.request('/device', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: 'code=ABCDEFGH&decision=approve',
    })

  expect((await post({ 'sec-fetch-site': 'same-site' })).status).toBe(403)
  expect((await post({ 'sec-fetch-site': 'cross-site' })).status).toBe(403)
  // What a browser sends from the page itself under no-referrer: allowed past the check.
  expect((await post({ 'sec-fetch-site': 'same-origin', origin: 'null' })).status).toBe(401)
  expect((await post({})).status).toBe(401)
})
test('device page and session lookup take a sign-in cookie, not a run token', async () => {
  const { user } = await signInSocial('google', {
    sub: 'google-sub',
    email: 'person@gmail.com',
    email_verified: true,
  })
  const as = (token: string) => ({ headers: { cookie: `__Host-nuphos-social=${token}` } })
  const runToken = signNuphosToken(user.id, 60)

  expect(await authenticateToken(runToken)).not.toBeNull()
  expect((await app.request('/session', as(runToken))).status).toBe(401)
  expect(await (await app.request('/device', as(runToken))).text()).not.toContain(
    'person@gmail.com',
  )
  const session = await createUserSession(user.id)

  expect((await app.request('/session', as(session))).status).toBe(200)
  expect(await (await app.request('/device', as(session))).text()).toContain('person@gmail.com')
})
test('"Use another account" makes the provider ask again', async () => {
  const location = async (path: string) =>
    new URL((await app.request(path)).headers.get('location')!).searchParams.get('prompt')

  expect(await location('/google/start')).toBeNull()
  expect(await location('/google/start?prompt=login')).toBe('select_account')
  expect(await location('/google/start?prompt=consent')).toBeNull()
})
test('device page counts every code lookup and decision against the approval quota', async () => {
  const keys: string[] = []
  let allow = true
  const device = new Hono().onError(errorHandler).route(
    '/device',
    createDeviceApproval(async (key) => {
      keys.push(key)

      return allow
    }),
  )
  const { user } = await signInSocial('google', {
    sub: 'google-sub',
    email: 'person@gmail.com',
    email_verified: true,
  })
  const headers = { cookie: `__Host-nuphos-social=${await createUserSession(user.id)}` }

  expect((await device.request('/device', { headers })).status).toBe(200)
  expect(keys).toEqual([])
  const wrongCodePage = await (await device.request('/device?code=ABCD-EFGH', { headers })).text()

  expectBrowserBrand(wrongCodePage, 'Aprovar entrada no Mexerica')
  expect(wrongCodePage).toContain('O código está incorreto ou expirou.')
  allow = false
  expect((await device.request('/device?code=ABCD-EFGH', { headers })).status).toBe(429)
  const post = await device.request('/device', {
    method: 'POST',
    headers: {
      ...headers,
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: 'code=ABCDEFGH&decision=approve',
  })

  expect(post.status).toBe(429)
  expect(keys).toEqual(Array(3).fill(`device-login:approve:${user.id}`))
})
test('device approval and its result pages use the browser brand', async () => {
  const device = new Hono().onError(errorHandler).route(
    '/device',
    createDeviceApproval(() => Promise.resolve(true)),
  )
  const { user } = await signInSocial('google', {
    sub: 'google-sub',
    email: 'person@gmail.com',
    email_verified: true,
  })
  const headers = {
    cookie: `__Host-nuphos-social=${await createUserSession(user.id)}`,
    'sec-fetch-site': 'same-origin',
    'content-type': 'application/x-www-form-urlencoded',
  }

  for (const [decision, result] of [
    ['approve', 'Entrada aprovada. Volte ao terminal.'],
    ['deny', 'Entrada recusada. O terminal não vai entrar na sua conta.'],
  ] as const) {
    const { userCode } = await startDeviceLogin({})
    const pending = await device.request(`/device?code=${userCode}`, { headers })
    const html = await pending.text()

    expect(pending.status).toBe(200)
    expectBrowserBrand(html, 'Aprovar entrada no Mexerica')
    expect(html).toContain('<b>Mexerica CLI</b> quer entrar no Mexerica')
    const response = await device.request('/device', {
      method: 'POST',
      headers,
      body: new URLSearchParams({ code: userCode, decision }),
    })
    const resultPage = await response.text()

    expect(response.status).toBe(200)
    expectBrowserBrand(resultPage, 'Aprovar entrada no Mexerica')
    expect(resultPage).toContain(result)
  }
})

test('nuphos login uses its configured approval page with or without OIDC', async () => {
  const cli = new Hono().onError(errorHandler).route(
    '/',
    createCliAuthRoutes(async () => true),
  )
  const verificationUri = async () => {
    const response = await cli.request('/device', { method: 'POST' })

    return ((await response.json()) as { verificationUri: string }).verificationUri
  }
  const saved = config.auth.publicBaseUrl

  try {
    config.auth.publicBaseUrl = 'https://backend.example.test'
    expect(await verificationUri()).toBe(`${config.auth.publicBaseUrl}/auth/social/device`)
    Object.assign(config.auth.oidc, {
      issuer: 'https://sso.example.test/oidc',
      clientId: 'c',
      clientSecret: 's',
    })
    expect(await verificationUri()).toBe(`${config.auth.publicBaseUrl}/auth/social/device`)
    config.auth.oidc.issuer = undefined
    for (const base of ['https://api.mexerica.app', 'https://api.nuphos.ai', 'https://nuphos.ai']) {
      config.auth.publicBaseUrl = base
      expect(await verificationUri()).toBe(`${base}/auth/social/device`)
    }
  } finally {
    config.auth.publicBaseUrl = saved
  }
})

for (const native of [true, false]) {
  test(`a temporary email is refused at the ${native ? 'native' : 'browser'} callback, and says why`, async () => {
    const registration = await registerNativeSession({
      redirectUri: 'mexerica://google-callback',
      codeChallenge: createHash('sha256').update('v'.repeat(43)).digest('base64url'),
      codeChallengeMethod: 'S256',
      clientState: 'ios-state',
    })
    const start = await app.request(
      native ? `/google/start?handle=${registration.handle}` : '/google/start',
    )
    const authorization = new URL(start.headers.get('location')!)
    const state = authorization.searchParams.get('state')!
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const kid = `temporary-${native}`
    const payload = {
      iss: 'https://accounts.google.com',
      aud: 'test-client',
      sub: 'temporary-subject',
      email: 'ana@mailinator.com',
      email_verified: true,
      nonce: authorization.searchParams.get('nonce'),
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 300,
    }
    const unsigned = `${Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`
    const token = `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), rsa.privateKey).toString('base64url')}`

    globalThis.fetch = (async (url: unknown) =>
      Response.json(
        String(url).endsWith('/token')
          ? { id_token: token }
          : { keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid, alg: 'RS256' }] },
      )) as typeof fetch
    const response = await app.request(`/google/callback?state=${state}&code=provider-code`, {
      headers: { cookie: `__Host-nuphos-oauth=${state}` },
    })

    expect(docs.get('users') ?? []).toHaveLength(0)
    if (native) {
      expect(response.status).toBe(302)
      expect(new URL(response.headers.get('location')!).searchParams.get('error')).toBe(
        'disposable_email_not_allowed',
      )
    } else {
      expect(response.status).toBe(400)
      expect(response.headers.get('content-type')).toContain('text/html')
      expect(await response.text()).toContain(
        'Endereços de e-mail temporários não são aceitos. Use outro endereço de e-mail.',
      )
    }
  })
}

const webReturn = 'https://web.example.test/api/web-auth/callback'
const register = (redirectUri: string) =>
  registerNativeSession({
    redirectUri,
    codeChallenge: 'a'.repeat(43),
    codeChallengeMethod: 'S256',
    clientState: 'state-1',
  })

async function withWebClient(run: () => Promise<void>) {
  const before = { ...config.web }

  Object.assign(config.web, { enabled: true, origin: 'https://web.example.test' })
  try {
    await run()
  } finally {
    Object.assign(config.web, before)
  }
}

test('the web return is taken only while the web client is on, and only letter for letter', async () => {
  await expect(register(webReturn)).rejects.toMatchObject({ code: 'invalid_redirect_uri' })
  await withWebClient(async () => {
    await register(webReturn)
    for (const other of [
      `${webReturn}/`,
      `${webReturn}?a=1`,
      'https://web.example.test/api/web-auth/other',
      'https://evil.example.test/api/web-auth/callback',
      'http://web.example.test/api/web-auth/callback',
    ])
      await expect(register(other)).rejects.toMatchObject({ code: 'invalid_redirect_uri' })
    config.web.enabled = false
    await expect(register(webReturn)).rejects.toMatchObject({ code: 'invalid_redirect_uri' })
  })
})

test('a failed sign-in of the web goes back to the web, never to the app', async () => {
  await withWebClient(async () => {
    const { handle } = await register(webReturn)
    const start = await app.request(`/google/start?handle=${handle}&confirm_link=1`)
    const state = new URL(start.headers.get('location')!).searchParams.get('state')!
    const cookies = start.headers.getSetCookie().map((line) => line.split(';')[0]!)

    expect(cookies).toContain('__Host-mexerica-web-signin=1')
    const headers = { cookie: cookies.join('; ') }
    const callback = `/google/callback?state=${state}&error=access_denied`
    const first = await app.request(callback, { headers })
    const back = new URL(first.headers.get('location')!)

    expect(`${back.origin}${back.pathname}`).toBe(webReturn)
    expect(back.searchParams.get('state')).toBe('state-1')
    const replayed = await (await app.request(callback, { headers })).text()

    expect(replayed).toContain('href="https://web.example.test/"')
    expect(replayed).not.toContain('mexerica://')
    expect(replayed).not.toContain('/auth/social/login')
  })
})

test('a sign-in from the app forgets an earlier one from the web', async () => {
  await withWebClient(async () => {
    const { handle } = await register(loopback)
    const start = await app.request(`/google/start?handle=${handle}`, {
      headers: { cookie: '__Host-mexerica-web-signin=1' },
    })

    expect(start.headers.getSetCookie().join('\n')).toContain(
      '__Host-mexerica-web-signin=; Max-Age=0',
    )
  })
})
