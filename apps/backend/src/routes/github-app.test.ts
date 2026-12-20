// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHmac } from 'node:crypto'

import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { MongoServerError, ObjectId } from 'mongodb'

import { config } from '@/config'
import { signInstallFlowState, verifyInstallFlowState } from '@/lib/byos/github-install-flow'
import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useByosGithub } from '@/lib/test/doubles/byos-github'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useModels } from '@/lib/test/doubles/models'
import { usePersonalCredentialsGithub } from '@/lib/test/doubles/personal-credentials-github'
import { useThreadQueue } from '@/lib/test/doubles/thread-queue'
import { buildSessionReservationKey } from '@/mexerica/bot-dispatch/idempotency'

import { githubAppRoutes } from './github-app'
import { githubInstallationsRoutes } from './github-installations'

const TEAM = new ObjectId()
const ADMIN = 'admin-user'
const OTHER_INSTALLATION = 7
const OWN_INSTALLATION = 42

let bindings: { _id: ObjectId; githubInstallations?: { installationId: number }[] } | null
let revoked: string[]
let webhookConversations: Record<string, unknown>[] = []
let startedTurns: { sessionId: string; messageId: string }[] = []
let queuedResourceTurns: { sessionId: string; resourceId: string }[] = []
let permissionStatus = 200
let permissionHeaders: Record<string, string> = {}
let commentPostResponses: (() => Response) | null = null
let postedComments: string[] = []
let linkedActorUserId: string | null = ADMIN
const webhookDeliveries = new Map<string, Record<string, unknown>>()
const webhookReservations = new Map<string, Record<string, unknown>>()
const webhookMigratedLinks: {
  conversationId: ObjectId
  sessionId: string
  teamId: string
  resource: Record<string, unknown>
}[] = []

useModels({
  teamByosBindings: () => ({
    findOne: () => Promise.resolve(bindings),
    find: () => ({ toArray: () => Promise.resolve(bindings ? [bindings] : []) }),
    updateOne: (_filter: unknown, update: { $push: { githubInstallations: never } }) => {
      bindings ??= { _id: TEAM }
      bindings.githubInstallations = [
        ...(bindings.githubInstallations ?? []),
        update.$push.githubInstallations,
      ]

      return Promise.resolve({ modifiedCount: 1, upsertedCount: 0 })
    },
  }),
})
useDb({
  db: () => ({
    collection: (name: string) => {
      if (name === 'personal_credentials') {
        return {
          find: () => ({
            limit: () => ({
              toArray: () =>
                Promise.resolve(linkedActorUserId ? [{ userId: linkedActorUserId }] : []),
            }),
          }),
        }
      }
      if (name === 'mexerica_bot_dispatch_deliveries') {
        return {
          find: (filter: Record<string, unknown>) => {
            const matched = [...webhookDeliveries.values()].filter((doc) => {
              if (filter.provider && doc.provider !== filter.provider) return false
              if (filter.deliveryId && doc.deliveryId !== filter.deliveryId) return false
              if (filter.resourceKey && doc.resourceKey !== filter.resourceKey) return false
              if (filter.botId && doc.botId !== filter.botId) return false
              if (filter.sessionId && typeof doc.sessionId !== 'string') return false
              const neId = (filter._id as { $ne?: string } | undefined)?.$ne

              if (neId && doc._id === neId) return false

              return true
            })

            return { limit: () => ({ toArray: () => Promise.resolve(matched) }) }
          },
          insertOne: (doc: Record<string, unknown> & { _id: string }) => {
            if (webhookDeliveries.has(doc._id)) {
              return Promise.reject(
                new MongoServerError({ message: 'E11000 duplicate key error', code: 11000 }),
              )
            }
            webhookDeliveries.set(doc._id, { ...doc })

            return Promise.resolve({ insertedId: doc._id })
          },
          findOne: (filter: {
            _id?: string
            provider?: string
            deliveryId?: string
            sessionId?: string
            status?: { $ne?: string; $in?: string[] }
          }) => {
            if (filter._id) {
              const doc = webhookDeliveries.get(filter._id)

              if (!doc) return Promise.resolve(null)
              if (filter.status?.$ne && doc.status === filter.status.$ne)
                return Promise.resolve(null)

              return Promise.resolve({ ...doc })
            }
            if (filter.deliveryId && filter.sessionId) {
              for (const doc of webhookDeliveries.values()) {
                if (
                  doc.provider === filter.provider &&
                  doc.deliveryId === filter.deliveryId &&
                  doc.sessionId === filter.sessionId &&
                  (!filter.status?.$in || filter.status.$in.includes(String(doc.status)))
                ) {
                  return Promise.resolve({ ...doc })
                }
              }
            }

            return Promise.resolve(null)
          },
          findOneAndUpdate: (
            filter: { _id: string; status?: string },
            update: { $set?: Record<string, unknown> },
            opts?: { returnDocument?: 'before' | 'after' },
          ) => {
            const doc = webhookDeliveries.get(filter._id)

            if (!doc || (filter.status && doc.status !== filter.status))
              return Promise.resolve(null)
            const before = { ...doc }

            if (update.$set) Object.assign(doc, update.$set)

            return Promise.resolve(opts?.returnDocument === 'before' ? before : { ...doc })
          },
          updateOne: (filter: { _id: string }, update: { $set?: Record<string, unknown> }) => {
            const doc = webhookDeliveries.get(filter._id)

            if (doc && update.$set) Object.assign(doc, update.$set)

            return Promise.resolve({ matchedCount: doc ? 1 : 0 })
          },
          deleteOne: (filter: { _id: string }) => {
            webhookDeliveries.delete(filter._id)

            return Promise.resolve({ deletedCount: 1 })
          },
        }
      }
      if (name === 'mexerica_bot_dispatch_sessions') {
        return {
          findOne: (filter: { _id: string }) =>
            Promise.resolve(webhookReservations.get(filter._id) ?? null),
          findOneAndUpdate: (
            filter: { _id: string },
            update: { $setOnInsert?: Record<string, unknown> },
          ) => {
            let doc = webhookReservations.get(filter._id)

            if (!doc && update.$setOnInsert) {
              doc = { ...update.$setOnInsert }
              webhookReservations.set(filter._id, doc)
            }

            return Promise.resolve(doc ? { ...doc } : null)
          },
        }
      }

      return {
        find: () => ({
          [Symbol.asyncIterator]: async function* () {},
          toArray: () => Promise.resolve([]),
        }),
        findOne: () => Promise.resolve(null),
        updateOne: () => Promise.resolve({ matchedCount: 0 }),
      }
    },
  }),
})
useAgentDb({
  agentConversations: () => ({
    find: (filter: Record<string, unknown>) => {
      const matched = webhookConversations.filter((doc) => {
        if ('linkedResources.key' in filter) {
          const links = (doc.linkedResources as { key: string }[] | undefined) ?? []

          return links.some((entry) => entry.key === filter['linkedResources.key'])
        }
        if (filter.avatar) return typeof doc.avatar === 'string' && !doc.archivedAt

        return true
      })

      return {
        limit: () => ({ toArray: () => Promise.resolve(matched) }),
        toArray: () => Promise.resolve(matched),
        [Symbol.asyncIterator]: async function* () {
          for (const row of matched) yield row
        },
      }
    },
    findOne: (filter: { _id?: ObjectId; sessionId?: string }) =>
      Promise.resolve(
        webhookConversations.find(
          (doc) =>
            (filter.sessionId && doc.sessionId === filter.sessionId) ||
            (filter._id && String(doc._id) === filter._id.toHexString()),
        ) ?? null,
      ),
    updateOne: () => Promise.resolve({ matchedCount: 1 }),
  }),
  resourceLinks: () => ({
    find: (filter: { 'resource.key'?: string; conversationId?: { $in?: ObjectId[] } }) => {
      const matched = webhookMigratedLinks.filter((row) => {
        if (filter['resource.key'] && row.resource.key !== filter['resource.key']) return false
        if (filter.conversationId?.$in) {
          return filter.conversationId.$in.some(
            (id) => id.toHexString() === row.conversationId.toHexString(),
          )
        }

        return true
      })
      const cursor = {
        sort: () => cursor,
        [Symbol.asyncIterator]: async function* () {
          for (const row of matched) yield row
        },
      }

      return cursor
    },
  }),
  getConversationBySessionId: (sessionId: string) =>
    Promise.resolve(
      (webhookConversations.find((doc) => doc.sessionId === sessionId) as never) ?? null,
    ),
  storeResource: (_actor: unknown, resource: unknown) => Promise.resolve(resource as never),
})
useConversationTurn({
  startConversationTurn: (data: { targetSessionId: string; messageId: string }) => {
    startedTurns.push({ sessionId: data.targetSessionId, messageId: data.messageId })

    return Promise.resolve({ status: 'started' as const, run: Promise.resolve('stop') })
  },
})
useThreadQueue({
  enqueueResourceTurn: (data: { sessionId: string; resourceId: string }) => {
    queuedResourceTurns.push({ sessionId: data.sessionId, resourceId: data.resourceId })

    return Promise.resolve()
  },
})
useIdentity({
  getTeamMembership: (userId: string) =>
    Promise.resolve(
      userId === ADMIN ? ({ role: 'ADMINISTRATOR', team: { name: 'Acme Team' } } as never) : null,
    ),
})
useByosGithub({
  getInstallation: (id: number) =>
    Promise.resolve({
      account: { login: 'acme', type: 'Organization', id: 1 },
      repositorySelection: 'all',
      id,
    } as never),
  getInstallationToken: () =>
    Promise.resolve({ token: 'ghs_test', expiresAt: new Date(Date.now() + 3600_000) }),
})
usePersonalCredentialsGithub({
  exchangeGithubCode: ({ code }: { code: string }) =>
    Promise.resolve({ accessToken: `tok-${code}`, refreshToken: null, expiresAt: null }),
  // The GitHub user behind every code here can access only their own installation.
  githubUserInstallationIds: () => Promise.resolve([OWN_INSTALLATION]),
  revokeGithubToken: (token: string) => {
    revoked.push(token)

    return Promise.resolve()
  },
})

const realFetch = globalThis.fetch
let orgRole: string | null = 'admin'

globalThis.fetch = ((input: string | URL, init?: RequestInit) => {
  const pathname = new URL(input).pathname

  if (pathname === '/user/memberships/orgs/acme' && orgRole) {
    return Promise.resolve(new Response(JSON.stringify({ state: 'active', role: orgRole })))
  }
  if (pathname === '/repos/acme/app/collaborators/alice/permission') {
    if (permissionStatus !== 200) {
      return Promise.resolve(
        new Response('{}', { status: permissionStatus, headers: permissionHeaders }),
      )
    }

    return Promise.resolve(new Response(JSON.stringify({ permission: 'write' })))
  }
  if (pathname === '/repos/acme/app/issues/56/comments' && init?.method === 'POST') {
    const bodyText = typeof init.body === 'string' ? init.body : ''

    if (commentPostResponses) {
      const custom = commentPostResponses()

      if (custom.ok) postedComments.push(bodyText)

      return Promise.resolve(custom)
    }
    postedComments.push(bodyText)

    return Promise.resolve(
      new Response(JSON.stringify({ id: 777 + postedComments.length }), { status: 201 }),
    )
  }

  return Promise.resolve(new Response('{}', { status: 404 }))
}) as unknown as typeof fetch

const saved = {
  github: { ...config.byos.github },
  jwtSecret: config.auth.jwtSecret,
  publicBackendUrl: config.agent.publicBackendUrl,
}

Object.assign(config.byos.github, {
  appSlug: 'nuphos',
  clientId: 'Iv1.client',
  clientSecret: 'gh-secret',
  setupRedirect: 'https://app.nuphos.test/github-callback',
  webhookSecret: 'gh-webhook-secret',
})
Object.assign(config.auth, { jwtSecret: 'test-secret' })
Object.assign(config.agent, { publicBackendUrl: 'https://api.nuphos.test' })
afterAll(() => {
  globalThis.fetch = realFetch
  Object.assign(config.byos.github, saved.github)
  Object.assign(config.auth, { jwtSecret: saved.jwtSecret })
  Object.assign(config.agent, { publicBackendUrl: saved.publicBackendUrl })
})

const app = new Hono()

app.route('/github-app', githubAppRoutes)
app.use('/teams/:teamId/*', async (c, next) => {
  c.set('teamId' as never, c.req.param('teamId'))
  c.set('teamRole' as never, 'ADMINISTRATOR')
  c.set('userId' as never, ADMIN)
  c.set('sessionId' as never, 'test-admin-session')
  await next()
})
app.route('/teams/:teamId/github-installations', githubInstallationsRoutes)
app.onError((err, c) =>
  err instanceof AppError ? c.json({ code: err.code }, err.status as 400) : c.text('boom', 500),
)

beforeEach(() => {
  orgRole = 'admin'
  bindings = null
  revoked = []
  webhookConversations = []
  startedTurns = []
  queuedResourceTurns = []
  permissionStatus = 200
  permissionHeaders = {}
  commentPostResponses = null
  postedComments = []
  linkedActorUserId = ADMIN
  webhookDeliveries.clear()
  webhookReservations.clear()
  webhookMigratedLinks.length = 0
})

function cookieOf(res: Response): string {
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
}

/**
 * Walks a flow from the client's ticket to the confirm page. `browser` is the
 * cookie the finishing browser presents; by default the one that opened it.
 */
async function runFlow(installationId: number, opts: { browser?: string } = {}) {
  const ticket = signInstallFlowState({ t: TEAM.toHexString(), u: ADMIN })
  const install = await app.request(`/github-app/install?ticket=${ticket}&state=client-nonce`)
  const opener = cookieOf(install)
  const installState = new URL(install.headers.get('location') ?? '').searchParams.get('state')
  const setup = await app.request(
    `/github-app/setup?installation_id=${String(installationId)}&setup_action=install&state=${installState ?? ''}`,
    { headers: { cookie: opener } },
  )
  const authorize = new URL(setup.headers.get('location') ?? '')
  const done = await app.request(
    `/github-app/setup?code=abc&state=${authorize.searchParams.get('state') ?? ''}`,
    { headers: { cookie: opts.browser ?? opener } },
  )

  return { install, opener, authorize, done }
}

function confirm(page: string, cookie: string) {
  const state = /name="state" value="([^"]+)"/u.exec(page)?.[1] ?? ''

  return app.request('/github-app/confirm', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ state }).toString(),
  })
}

describe('GitHub installation flow', () => {
  test('binds after the GitHub user proves access and confirms the team', async () => {
    const { install, opener, authorize, done } = await runFlow(OWN_INSTALLATION)

    expect(install.headers.get('location')).toStartWith(
      'https://github.com/apps/nuphos/installations/new?state=',
    )
    expect(authorize.origin + authorize.pathname).toBe('https://github.com/login/oauth/authorize')
    expect(authorize.searchParams.get('redirect_uri')).toBe(
      'https://api.nuphos.test/github-app/setup',
    )

    const page = await done.text()

    expect(page).toContain('Acme Team')
    expect(page).toContain('acme')
    expect(bindings).toBeNull()
    expect(revoked).toEqual(['tok-abc'])

    const confirmed = await confirm(page, opener)
    const back = new URL(confirmed.headers.get('location') ?? '')

    expect(back.origin + back.pathname).toBe('https://app.nuphos.test/github-callback')
    expect(back.searchParams.get('installation_id')).toBe(String(OWN_INSTALLATION))
    expect(back.searchParams.get('state')).toBe('client-nonce')
    expect(bindings?.githubInstallations?.map((b) => b.installationId)).toEqual([OWN_INSTALLATION])
  })

  test('binds into a team document another connector created without the field', async () => {
    bindings = { _id: TEAM }
    const { opener, done } = await runFlow(OWN_INSTALLATION)
    const confirmed = await confirm(await done.text(), opener)

    expect(confirmed.status).toBe(302)
    expect(bindings.githubInstallations?.map((b) => b.installationId)).toEqual([OWN_INSTALLATION])
  })

  test.each(['mexerica', 'nuphos', 'zeabur-atlas'])(
    'returns a %s client configuration to Mexerica only',
    async (scheme) => {
      const previous = config.byos.github.setupRedirect

      config.byos.github.setupRedirect = `${scheme}://github-callback`
      try {
        const { opener, done } = await runFlow(OWN_INSTALLATION)
        const confirmed = await confirm(await done.text(), opener)
        const body = await confirmed.text()

        expect(confirmed.status).toBe(200)
        expect(body).toContain(
          `mexerica://github-callback?installation_id=${OWN_INSTALLATION}&amp;setup_action=install&amp;state=client-nonce`,
        )
        expect(body).not.toContain('nuphos://')
        expect(body).not.toContain('zeabur-atlas://')
      } finally {
        config.byos.github.setupRedirect = previous
      }
    },
  )

  test("does not bind an installation the GitHub user can't access", async () => {
    const { done } = await runFlow(OTHER_INSTALLATION)

    expect(done.status).toBe(302)
    expect(bindings).toBeNull()
    expect(revoked).toEqual(['tok-abc'])
  })

  test.each(['member', null])('does not bind a user who is not an owner (%s)', async (role) => {
    orgRole = role
    const { done } = await runFlow(OWN_INSTALLATION)

    expect(done.status).toBe(403)
    expect(await done.json()).toEqual({ code: 'github_admin_required' })
    expect(bindings).toBeNull()
  })

  test('a flow finished in a different browser does not bind', async () => {
    const { done } = await runFlow(OWN_INSTALLATION, { browser: '' })

    expect(done.status).toBe(400)
    expect(bindings).toBeNull()
  })

  test('confirming needs the same browser', async () => {
    const { done } = await runFlow(OWN_INSTALLATION)

    expect((await confirm(await done.text(), 'nuphos_github_install=other')).status).toBe(400)
    expect(bindings).toBeNull()
  })

  test('confirming needs a state GitHub verified', async () => {
    const { opener, authorize } = await runFlow(OWN_INSTALLATION)
    const unverified = authorize.searchParams.get('state') ?? ''

    expect((await confirm(`name="state" value="${unverified}"`, opener)).status).toBe(400)
    expect(bindings).toBeNull()
  })

  test('a verified state cannot be re-pointed at another installation', async () => {
    const { opener, done } = await runFlow(OWN_INSTALLATION)
    const verified = /name="state" value="([^"]+)"/u.exec(await done.text())?.[1] ?? ''
    const repointed = await app.request(
      `/github-app/setup?installation_id=${String(OTHER_INSTALLATION)}&state=${verified}`,
      { headers: { cookie: opener } },
    )

    expect(repointed.status).toBe(400)
    const leaked = new URL(repointed.headers.get('location') ?? 'https://x.test').searchParams

    expect(
      (await confirm(`name="state" value="${leaked.get('state') ?? ''}"`, opener)).status,
    ).toBe(400)
    expect(bindings).toBeNull()
  })

  test('rejects a forged or tampered state', async () => {
    const res = await app.request('/github-app/setup?installation_id=7&state=forged.sig')

    expect(res.status).toBe(400)
    expect(((await res.json()) as { code: string }).code).toBe('invalid_github_install_state')

    const real = signInstallFlowState({ t: TEAM.toHexString(), u: ADMIN })
    const [payload, sig] = real.split('.')
    const tampered = Buffer.from(
      JSON.stringify({ ...verifyInstallFlowState(real), t: new ObjectId().toHexString() }),
    ).toString('base64url')

    expect(payload).not.toBe(tampered)
    expect(verifyInstallFlowState(`${tampered}.${sig ?? ''}`)).toBeNull()
  })

  test('keeps the share choice from the ticket through the install redirect', async () => {
    const sh = { mode: 'private' as const, memberIds: [] }
    const ticket = signInstallFlowState({ t: TEAM.toHexString(), u: ADMIN, sh })
    const install = await app.request(`/github-app/install?ticket=${ticket}`)
    const state = new URL(install.headers.get('location') ?? '').searchParams.get('state') ?? ''

    expect(verifyInstallFlowState(state)).toMatchObject({ sh })
  })

  test('rejects a callback without the signed state', async () => {
    const res = await app.request('/github-app/setup?installation_id=42&setup_action=install')

    expect(res.status).toBe(400)
  })
})

function bind(installationId: number) {
  return app.request(`/teams/${TEAM.toHexString()}/github-installations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ installationId }),
  })
}

describe('POST /teams/:teamId/github-installations', () => {
  test('refuses an installation the setup callback did not bind', async () => {
    const res = await bind(OTHER_INSTALLATION)

    expect(res.status).toBe(403)
    expect(bindings).toBeNull()
  })

  test('confirms an installation the setup callback bound', async () => {
    const { opener, done } = await runFlow(OWN_INSTALLATION)

    await confirm(await done.text(), opener)
    const res = await bind(OWN_INSTALLATION)

    expect(res.status).toBe(201)
    expect(((await res.json()) as { installationId: number }).installationId).toBe(OWN_INSTALLATION)
  })

  test('install-url starts the flow on the backend with a signed ticket', async () => {
    const res = await app.request(
      `/teams/${TEAM.toHexString()}/github-installations/install-url?state=android-nonce`,
    )
    const url = new URL(((await res.json()) as { url: string }).url)

    expect(url.origin + url.pathname).toBe('https://api.nuphos.test/github-app/install')
    expect(verifyInstallFlowState(url.searchParams.get('ticket') ?? '')).toMatchObject({
      t: TEAM.toHexString(),
      u: ADMIN,
      s: 'android-nonce',
    })
  })
})

function signedWebhook(event: string, delivery: string, bodyObj: unknown) {
  const body = JSON.stringify(bodyObj)
  const key = config.byos.github.webhookSecret ?? ''
  const sig = `sha256=${createHmac('sha256', key).update(body).digest('hex')}`

  return app.request('/github-app/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-github-event': event,
      'x-github-delivery': delivery,
      'x-hub-signature-256': sig,
    },
    body,
  })
}

describe('POST /github-app/webhook bot-dispatch coordination', () => {
  test('starts at most one turn per (deliveryId, sessionId) while still waking other linked sessions', async () => {
    const teamHex = TEAM.toHexString()
    const resourceKey = `github/${String(OWN_INSTALLATION)}/99/56`

    bindings = { _id: TEAM, githubInstallations: [{ installationId: OWN_INSTALLATION }] }
    webhookConversations = [
      {
        sessionId: 'bot-qa',
        userId: ADMIN,
        teamId: teamHex,
        title: 'QA Bot',
        avatar: '05-rembrandt',
        agentRuntime: 'claude-code',
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
      },
      {
        sessionId: 'work-qa',
        userId: ADMIN,
        teamId: teamHex,
        parentSessionId: 'bot-qa',
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
        linkedResources: [
          {
            id: 'res-qa',
            key: resourceKey,
            provider: 'github',
            integrationId: String(OWN_INSTALLATION),
            state: 'open',
          },
        ],
      },
      {
        sessionId: 'other-session',
        userId: ADMIN,
        teamId: teamHex,
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
        linkedResources: [
          {
            id: 'res-other',
            key: resourceKey,
            provider: 'github',
            integrationId: String(OWN_INSTALLATION),
            state: 'open',
          },
        ],
      },
    ]
    webhookReservations.set(buildSessionReservationKey(teamHex, 'bot-qa', resourceKey), {
      _id: buildSessionReservationKey(teamHex, 'bot-qa', resourceKey),
      sessionId: 'work-qa',
    })

    const res = await signedWebhook('issue_comment', 'del-coord-1', {
      action: 'created',
      installation: { id: OWN_INSTALLATION },
      repository: { id: 99, full_name: 'acme/app' },
      sender: { id: 5001, type: 'User', login: 'alice' },
      issue: { number: 56, title: 'Fix bug', state: 'open' },
      comment: { id: 401, body: '@mexerica qa-bot verifique' },
    })

    expect(res.status).toBe(204)
    expect(startedTurns.map((t) => t.sessionId)).toEqual(['work-qa'])
    expect(queuedResourceTurns.map((t) => t.sessionId)).toEqual(['other-session'])

    // Redelivery after actor link is revoked still never wakes work-qa via either path.
    linkedActorUserId = null
    queuedResourceTurns = []
    const redelivery = await signedWebhook('issue_comment', 'del-coord-1', {
      action: 'created',
      installation: { id: OWN_INSTALLATION },
      repository: { id: 99, full_name: 'acme/app' },
      sender: { id: 5001, type: 'User', login: 'alice' },
      issue: { number: 56, title: 'Fix bug', state: 'open' },
      comment: { id: 401, body: '@mexerica qa-bot verifique' },
    })

    expect(redelivery.status).toBe(204)
    expect(startedTurns.map((t) => t.sessionId)).toEqual(['work-qa'])
    expect(queuedResourceTurns.map((t) => t.sessionId)).toEqual(['other-session'])
  })

  test('does NOT let routeResourceWebhook wake a private Bot session denied by bot-dispatch', async () => {
    const teamHex = TEAM.toHexString()
    const resourceKey = `github/${String(OWN_INSTALLATION)}/99/56`

    bindings = { _id: TEAM, githubInstallations: [{ installationId: OWN_INSTALLATION }] }
    linkedActorUserId = null
    webhookConversations = [
      {
        sessionId: 'bot-qa',
        userId: ADMIN,
        teamId: teamHex,
        title: 'QA Bot',
        avatar: '05-rembrandt',
        agentRuntime: 'claude-code',
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
      },
      {
        sessionId: 'work-qa',
        userId: ADMIN,
        teamId: teamHex,
        parentSessionId: 'bot-qa',
        webhookDispatched: true,
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
        linkedResources: [
          {
            id: 'res-qa',
            key: resourceKey,
            provider: 'github',
            integrationId: String(OWN_INSTALLATION),
            state: 'open',
          },
        ],
      },
    ]

    const res = await signedWebhook('issue_comment', 'del-denied-priv', {
      action: 'created',
      installation: { id: OWN_INSTALLATION },
      repository: { id: 99, full_name: 'acme/app' },
      sender: { id: 5001, type: 'User', login: 'alice' },
      issue: { number: 56, title: 'Private PR', state: 'open' },
      comment: { id: 405, body: '@mexerica qa-bot rode' },
    })

    expect(res.status).toBe(204)
    expect(startedTurns).toEqual([])
    expect(queuedResourceTurns).toEqual([])
  })

  test('blocks ALL ambiguous candidate work sessions (including migrated agent_resource_links) from waking via fallback', async () => {
    const teamHex = TEAM.toHexString()
    const resourceKey = `github/${String(OWN_INSTALLATION)}/99/56`
    const oid1 = new ObjectId()
    const oid2 = new ObjectId()

    bindings = { _id: TEAM, githubInstallations: [{ installationId: OWN_INSTALLATION }] }
    webhookConversations = [
      {
        sessionId: 'bot-qa',
        userId: ADMIN,
        teamId: teamHex,
        title: 'QA Bot',
        avatar: '05-rembrandt',
        agentRuntime: 'claude-code',
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
      },
      {
        _id: oid1,
        sessionId: 'work-cand-1',
        userId: ADMIN,
        teamId: teamHex,
        parentSessionId: 'bot-qa',
        resourceLinkRevision: 1,
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
      },
      {
        _id: oid2,
        sessionId: 'work-cand-2',
        userId: ADMIN,
        teamId: teamHex,
        parentSessionId: 'bot-qa',
        resourceLinkRevision: 1,
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
      },
    ]
    webhookMigratedLinks.push(
      {
        conversationId: oid1,
        sessionId: 'work-cand-1',
        teamId: teamHex,
        resource: {
          id: 'res-cand-1',
          key: resourceKey,
          provider: 'github',
          integrationId: String(OWN_INSTALLATION),
          state: 'open',
        },
      },
      {
        conversationId: oid2,
        sessionId: 'work-cand-2',
        teamId: teamHex,
        resource: {
          id: 'res-cand-2',
          key: resourceKey,
          provider: 'github',
          integrationId: String(OWN_INSTALLATION),
          state: 'open',
        },
      },
    )

    const res = await signedWebhook('issue_comment', 'del-ambig-2', {
      action: 'created',
      installation: { id: OWN_INSTALLATION },
      repository: { id: 99, full_name: 'acme/app' },
      sender: { id: 5001, type: 'User', login: 'alice' },
      issue: { number: 56, title: 'Ambiguous PR', state: 'open' },
      comment: { id: 406, body: '@mexerica qa-bot verifique' },
    })

    expect(res.status).toBe(204)
    expect(startedTurns).toEqual([])
    expect(queuedResourceTurns).toEqual([])
  })

  test('surfaces 503 on transient 5xx and 403 rate-limit GitHub permission errors without blocking routeResourceWebhook', async () => {
    const teamHex = TEAM.toHexString()
    const resourceKey = `github/${String(OWN_INSTALLATION)}/99/56`

    bindings = { _id: TEAM, githubInstallations: [{ installationId: OWN_INSTALLATION }] }
    webhookConversations = [
      {
        sessionId: 'ordinary-session',
        userId: ADMIN,
        teamId: teamHex,
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
        linkedResources: [
          {
            id: 'res-ordinary',
            key: resourceKey,
            provider: 'github',
            integrationId: String(OWN_INSTALLATION),
            state: 'open',
          },
        ],
      },
    ]
    permissionStatus = 502

    // GitHub does not automatically retry 503 webhooks; we still return 503 to surface the
    // transient dispatch failure in GitHub's delivery log while letting routeResourceWebhook run.
    const res502 = await signedWebhook('pull_request', 'del-503-pr', {
      action: 'opened',
      installation: { id: OWN_INSTALLATION },
      repository: { id: 99, full_name: 'acme/app' },
      sender: { id: 5001, type: 'User', login: 'alice' },
      pull_request: {
        number: 56,
        title: 'Fix bug',
        body: '@mexerica qa-bot verifique',
        state: 'open',
      },
    })

    expect(res502.status).toBe(503)
    expect(queuedResourceTurns.map((t) => t.sessionId)).toEqual(['ordinary-session'])

    queuedResourceTurns = []
    permissionStatus = 403
    permissionHeaders = { 'x-ratelimit-remaining': '0' }
    const resRateLimit = await signedWebhook('issue_comment', 'del-403-rl', {
      action: 'created',
      installation: { id: OWN_INSTALLATION },
      repository: { id: 99, full_name: 'acme/app' },
      sender: { id: 5001, type: 'User', login: 'alice' },
      issue: { number: 56, title: 'Fix bug', state: 'open' },
      comment: { id: 403, body: '@mexerica qa-bot verifique' },
    })

    expect(resRateLimit.status).toBe(503)
  })

  test('continues to the second bot AND still runs routeResourceWebhook when the first bot confirmation comment fails transiently', async () => {
    const teamHex = TEAM.toHexString()
    const resourceKey = `github/${String(OWN_INSTALLATION)}/99/56`

    bindings = { _id: TEAM, githubInstallations: [{ installationId: OWN_INSTALLATION }] }
    webhookConversations = [
      {
        sessionId: 'bot-qa',
        userId: ADMIN,
        teamId: teamHex,
        title: 'QA Bot',
        avatar: '05-rembrandt',
        agentRuntime: 'claude-code',
        public: true,
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
      },
      {
        sessionId: 'bot-dev',
        userId: ADMIN,
        teamId: teamHex,
        title: 'Dev Bot',
        avatar: '06-vermeer',
        agentRuntime: 'claude-code',
        public: true,
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
      },
      {
        sessionId: 'work-qa',
        userId: ADMIN,
        teamId: teamHex,
        parentSessionId: 'bot-qa',
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
        linkedResources: [
          {
            id: 'res-qa',
            key: resourceKey,
            provider: 'github',
            integrationId: String(OWN_INSTALLATION),
            state: 'open',
          },
        ],
      },
      {
        sessionId: 'work-dev',
        userId: ADMIN,
        teamId: teamHex,
        parentSessionId: 'bot-dev',
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
        linkedResources: [
          {
            id: 'res-dev',
            key: resourceKey,
            provider: 'github',
            integrationId: String(OWN_INSTALLATION),
            state: 'open',
          },
        ],
      },
      {
        sessionId: 'other-session',
        userId: ADMIN,
        teamId: teamHex,
        credentialAccess: { githubInstallationIds: [String(OWN_INSTALLATION)] },
        linkedResources: [
          {
            id: 'res-other',
            key: resourceKey,
            provider: 'github',
            integrationId: String(OWN_INSTALLATION),
            state: 'open',
          },
        ],
      },
    ]
    webhookReservations.set(buildSessionReservationKey(teamHex, 'bot-qa', resourceKey), {
      _id: buildSessionReservationKey(teamHex, 'bot-qa', resourceKey),
      sessionId: 'work-qa',
    })
    webhookReservations.set(buildSessionReservationKey(teamHex, 'bot-dev', resourceKey), {
      _id: buildSessionReservationKey(teamHex, 'bot-dev', resourceKey),
      sessionId: 'work-dev',
    })

    // First bot confirmation comment POST hits transient 503; second bot comment succeeds.
    let commentAttempts = 0

    commentPostResponses = () => {
      commentAttempts += 1
      if (commentAttempts === 1) {
        return new Response('Service Unavailable', { status: 503 })
      }

      return new Response(JSON.stringify({ id: 901 }), { status: 201 })
    }

    const res = await signedWebhook('issue_comment', 'del-2bots-comment-503', {
      action: 'created',
      installation: { id: OWN_INSTALLATION },
      repository: { id: 99, full_name: 'acme/app' },
      sender: { id: 5001, type: 'User', login: 'alice' },
      issue: { number: 56, title: 'Two bots', state: 'open' },
      comment: { id: 410, body: '@mexerica qa-bot e @mexerica dev-bot revisem' },
    })

    expect(res.status).toBe(503)
    expect(startedTurns.map((t) => t.sessionId)).toEqual(['work-qa', 'work-dev'])
    expect(postedComments).toHaveLength(1)
    expect(postedComments[0]).toContain('Dev Bot')
    // routeResourceWebhook still woke other-session while skipping BOTH handled bot sessions.
    expect(queuedResourceTurns.map((t) => t.sessionId)).toEqual(['other-session'])
  })
})
