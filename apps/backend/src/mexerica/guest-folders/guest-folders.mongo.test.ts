import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { app } from '@/index-app'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { leaveTeam, removeUserFromTeam } from '@/lib/identity/team-removal'
import { addUserToTeam } from '@/lib/identity/teams'

import { PRESETS } from './contract'
import { GUEST_COOKIE } from './pages'
import { DAY_MS, EVENT_COLLECTION, ensureIndexes, events, shares, versions } from './store'

import type {
  GuestFolderResponse,
  GuestFile,
  InviteGuestRequest,
  InviteGuestResponse,
  PublishVersionResponse,
  UpdateGuestResponse,
} from './contract'

const [admin, owner] = [new ObjectId(), new ObjectId()] as const
const originals = { enabled: config.mexericaGuestFolders, ip: config.clientIpSource }
const normal = (path: string, patch?: string): GuestFile => ({
  path,
  status: 'modified',
  additions: 1,
  deletions: 0,
  patch,
})
const everyday = 'Visible change'
const standard = normal('welcome.txt', `@@ -0,0 +1 @@\n+${everyday}\n`)
let ownerToken: string
let adminToken: string
let team: ObjectId
let sessionId: string
let folder: string
let requests = 0
const prefix = crypto.getRandomValues(new Uint16Array(1))[0]!.toString(16)

function ownerCall(method: string, suffix = '', data?: unknown, token = ownerToken) {
  return app.request(folder + suffix, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(data !== undefined && { body: JSON.stringify(data) }),
  })
}

function visitor(
  path: string,
  opts: {
    method?: string
    cookie?: string
    body?: string
    site?: string
    type?: string
    caller?: number
    token?: string
  } = {},
) {
  const method = opts.method ?? 'GET'
  const caller = opts.caller ?? ++requests

  return app.request(path, {
    method,
    headers: {
      // A different trusted test caller per request unless a test exercises the per-caller limit.
      'CF-Connecting-IP': ['fd00', prefix, caller.toString(16), '0', '', '1'].join(':'),
      ...(opts.cookie && { Cookie: opts.cookie }),
      ...(opts.token && { Authorization: `Bearer ${opts.token}` }),
      ...(method === 'POST' && {
        'Sec-Fetch-Site': opts.site ?? 'same-origin',
        'Content-Type': opts.type ?? 'application/x-www-form-urlencoded',
      }),
    },
    ...(method === 'POST' && { body: opts.body ?? '' }),
  })
}

async function json<T>(request: Response | Promise<Response>, status = 200): Promise<T> {
  const res = await request

  expect(res.status).toBe(status)

  return res.json() as Promise<T>
}

const publish = (files = [standard]) =>
  json<PublishVersionResponse>(ownerCall('PUT', '/version', { files }))
const invite = (input: InviteGuestRequest = { name: 'Ari', rights: PRESETS.view }) =>
  json<InviteGuestResponse>(ownerCall('POST', '/guests', input), 201)
const readOwner = () => json<GuestFolderResponse>(ownerCall('GET'))
const publicFolder = (id: string) => `/mexerica-guest/${id}`
const entry = (url: string) => new URL(url).pathname
const revoke = (id: string) => ownerCall('DELETE', `/guests/${id}`)

async function accept(invitation: InviteGuestResponse) {
  const response = await visitor(entry(invitation.url), { method: 'POST' })

  expect(response.status).toBe(303)
  expect(response.headers.get('location')).toBe(publicFolder(invitation.guest.id))
  const set = response.headers.get('Set-Cookie') ?? ''

  expect(set).toContain(`Path=${publicFolder(invitation.guest.id)}`)
  expect(set).toContain('Secure')
  expect(set).toContain('HttpOnly')
  expect(set).toContain('SameSite=Lax')
  const cookie = set.split(';')[0] ?? ''

  expect(cookie.startsWith(`${GUEST_COOKIE}=`)).toBe(true)

  return { cookie, path: publicFolder(invitation.guest.id), id: invitation.guest.id }
}

function send(guest: Awaited<ReturnType<typeof accept>>, text: string, kind = 'comment') {
  return visitor(`${guest.path}/messages`, {
    method: 'POST',
    cookie: guest.cookie,
    body: new URLSearchParams({ text, kind }).toString(),
  })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('guest folders on MongoDB', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use the test Mongo URI and a test database')
    await connectDb()
    await ensureIndexes()

    const now = new Date()

    for (const [id, name] of [
      [admin, 'Administrator'],
      [owner, 'Owner'],
    ] as const) {
      await users().insertOne({
        _id: id,
        name,
        username: id.toHexString(),
        email: `${id.toHexString()}@${new URL(config.auth.publicBaseUrl).hostname}`,
        avatarURL: '',
        language: 'en-US',
        createdAt: now,
        updatedAt: now,
      })
    }
    ownerToken = await createUserSession(owner.toHexString())
    adminToken = await createUserSession(admin.toHexString())
    config.mexericaGuestFolders = true
    config.clientIpSource = { kind: 'cloudflare' }
  })

  beforeEach(async () => {
    team = new ObjectId()
    sessionId = crypto.randomUUID()
    folder = `/teams/${team.toHexString()}/mexerica-guest-folders/${sessionId}`
    const now = new Date()

    await teams().insertOne({
      _id: team,
      name: 'Guest folder tests',
      ownerID: admin,
      avatarUrl: '',
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [
        { userId: admin, role: 'ADMINISTRATOR', joinedAt: now },
        { userId: owner, role: 'EDITOR', joinedAt: now },
      ],
    })
    await agentConversations().insertOne({
      sessionId,
      teamId: team.toHexString(),
      userId: owner.toHexString(),
      title: 'Garden project',
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    })
  })

  afterEach(async () => {
    config.mexericaGuestFolders = true
    const scope = { teamId: team.toHexString() }

    await Promise.all([
      events().deleteMany(scope),
      versions().deleteMany(scope),
      shares().deleteMany(scope),
      agentConversations().deleteOne({ sessionId }),
      teams().deleteOne({ _id: team }),
    ])
  })

  afterAll(async () => {
    config.mexericaGuestFolders = originals.enabled
    config.clientIpSource = originals.ip
    const ids = { $in: [admin, owner] }

    await cliTokens().deleteMany({ userId: { $in: [admin.toHexString(), owner.toHexString()] } })
    await userSessions().deleteMany({ userId: { $in: [admin.toHexString(), owner.toHexString()] } })
    await users().deleteMany({ _id: ids })
    await closeDb()
  })

  test('view preset reads and nothing else works', async () => {
    await publish()
    const invited = await invite()
    const token = entry(invited.url).split('/').at(-1) ?? ''
    const path = publicFolder(invited.guest.id)

    expect((await visitor(path, { token })).status).toBe(404)
    const preview = await visitor(entry(invited.url))

    expect(preview.status).toBe(200)
    expect(await preview.text()).toContain('You’ll enter as')
    const guest = await accept(invited)
    const list = await visitor(guest.path, guest)
    const file = await visitor(`${guest.path}/files/0`, guest)

    expect(list.status).toBe(200)
    expect(list.headers.get('refresh')).toBe('30')
    expect(await list.text()).toContain('welcome.txt')
    expect(file.status).toBe(200)
    expect(await file.text()).toContain(everyday)
    expect((await visitor(`${guest.path}/messages`, guest)).status).toBe(404)
    expect((await send(guest, 'Can you change the heading?')).status).toBe(404)

    for (const restricted of [
      folder,
      `/agent/conversations/${sessionId}`,
      '/agent/devices',
      '/mexerica-vault/entries',
    ]) {
      for (const credential of [token, guest.cookie.slice(GUEST_COOKIE.length + 1)]) {
        expect(
          (await visitor(restricted, { cookie: guest.cookie, token: credential })).status,
        ).toBe(401)
      }
    }
  })

  test('env files, keys and detected secrets never reach the page', async () => {
    const hidden = {
      path: 'notes.txt',
      patch: '@@ -0,0 +1 @@\n+-----BEGIN PRIVATE KEY-----\n',
    }
    const removed = {
      path: 'removed.txt',
      patch: '@@ -1 +0,0 @@\n------BEGIN PRIVATE KEY-----\n',
    }
    const protectedNames = [
      '.env.example',
      '.ssh/id_rsa',
      '.git/config',
      '/outside',
      'app/../escape',
    ]
    const { hiddenPaths } = await publish([
      normal('welcome.txt', '@@ -0,0 +1 @@\n+<strong>Safe example</strong>'),
      ...protectedNames.map((name) => normal(name, '+Never shown')),
      { ...normal('renamed.txt'), status: 'renamed', previousPath: 'config/.aws/credentials' },
      normal(hidden.path, hidden.patch),
      normal(removed.path, removed.patch),
    ])

    expect(hiddenPaths).toEqual([...protectedNames, 'renamed.txt', hidden.path, removed.path])
    const guest = await accept(await invite())
    const list = await (await visitor(guest.path, guest)).text()

    expect(list).toContain('notes.txt')

    for (const path of [...protectedNames, 'renamed.txt']) expect(list).not.toContain(path)
    const file = await (await visitor(`${guest.path}/files/0`, guest)).text()

    expect(file).toContain('&lt;strong&gt;Safe example&lt;/strong&gt;')
    expect(file).not.toContain('<strong>Safe example</strong>')

    for (const index of [1, 2]) {
      const page = await (await visitor(`${guest.path}/files/${index}`, guest)).text()

      expect(page).toContain('contents of this file are unavailable')
      expect(page).not.toContain('PRIVATE KEY')
    }
    const stored = await versions().findOne({ sessionId })

    expect(stored?.files.map((file) => file.omitted)).toEqual([undefined, 'protected', 'protected'])
    expect(JSON.stringify(stored)).not.toContain('PRIVATE KEY')
  })

  test('daily and total limits refuse with a clear notice', async () => {
    const guest = await accept(
      await invite({ name: 'Ari', rights: PRESETS.comment, limits: { daily: 2, total: 3 } }),
    )
    const messagePage = await visitor(`${guest.path}/messages`, guest)

    expect(messagePage.headers.has('refresh')).toBe(false)
    expect((await send(guest, 'First')).status).toBe(303)
    expect((await send(guest, 'Second')).status).toBe(303)
    const day = await send(guest, 'Over the daily limit')

    expect(day.status).toBe(429)
    expect(await day.text()).toContain('reached today’s limit')

    await shares().updateOne({ _id: guest.id }, { $set: { 'used.day': '2000-01-01' } })
    expect((await send(guest, 'Third on a new UTC day')).status).toBe(303)
    const total = await send(guest, 'Over the invitation limit')

    expect(total.status).toBe(429)
    expect(await total.text()).toContain('used all the messages')
    expect((await readOwner()).messages).toHaveLength(3)
    expect((await shares().findOne({ _id: guest.id }))?.used).toMatchObject({ today: 1, total: 3 })
  })

  test('parallel sends never pass the limit', async () => {
    const guest = await accept(
      await invite({ name: 'Ari', rights: PRESETS.collaborate, limits: { daily: 5 } }),
    )
    const responses = await Promise.all(
      Array.from({ length: 30 }, (_, i) => send(guest, `Request ${i}`, 'request')),
    )

    expect(responses.filter((res) => res.status === 303)).toHaveLength(5)
    expect(responses.filter((res) => res.status === 429)).toHaveLength(25)
    const state = await readOwner()

    expect(state.messages).toHaveLength(5)
    expect(state.messages.every((msg) => msg.kind === 'request')).toBe(true)
    expect(state.guests[0]?.used.total).toBe(5)
  })

  test('revoking ends the next request and one already in progress', async () => {
    await publish()
    const guest = await accept(await invite())
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const updateOne = Reflect.get(
      Collection.prototype,
      'updateOne',
    ) as typeof Collection.prototype.updateOne
    const spy = spyOn(Collection.prototype, 'updateOne').mockImplementation(async function (
      this: Collection,
      ...args: Parameters<typeof updateOne>
    ) {
      if (this.collectionName === EVENT_COLLECTION) {
        started.resolve()
        await resume.promise
      }

      return updateOne.apply(this, args)
    })

    const pending = Promise.resolve(visitor(`${guest.path}/files/0`, guest))

    try {
      await Promise.race([
        started.promise,
        pending.then(() => {
          throw new Error('File page returned before audit')
        }),
      ])
      await teams().updateOne(
        { _id: team, 'members.userId': owner },
        { $set: { 'members.$.role': 'VIEWER' } },
      )
      expect((await revoke(guest.id)).status).toBe(200)
      expect((await visitor(guest.path, guest)).status).toBe(404)
      expect(await versions().countDocuments({ sessionId })).toBe(0)
    } finally {
      resume.resolve()
      await pending
      spy.mockRestore()
    }

    const response = await pending

    expect(response.status).toBe(404)
    expect(await response.text()).not.toContain(everyday)
  })

  test('a new link signs the old browser out', async () => {
    const first = await invite()
    const guest = await accept(first)
    const next = await json<UpdateGuestResponse>(
      ownerCall('PATCH', `/guests/${guest.id}`, { renewLink: true }),
    )

    expect(next.url).toBeDefined()
    expect((await visitor(guest.path, guest)).status).toBe(404)
    expect((await visitor(entry(first.url), { method: 'POST' })).status).toBe(404)

    const reentered = await accept({ guest: next.guest, url: next.url! })

    expect((await visitor(reentered.path, reentered)).status).toBe(200)
    expect((await readOwner()).guests[0]).not.toHaveProperty('url')
  })

  test('a guest enters once without becoming a user or member', async () => {
    const initialUsers = await users().countDocuments()
    const initialSessions = await userSessions().countDocuments()
    const invitation = await invite()
    const path = entry(invitation.url)
    const rawToken = path.split('/').at(-1) ?? ''

    expect((await visitor(path)).status).toBe(200)
    expect((await visitor(path, { method: 'POST', site: 'same-site' })).status).toBe(404)
    expect((await visitor(path, { method: 'POST', type: 'application/json' })).status).toBe(404)
    const responses = await Promise.all([
      visitor(path, { method: 'POST' }),
      visitor(path, { method: 'POST' }),
    ])

    expect(responses.map((res) => res.status).sort((a, b) => a - b)).toEqual([303, 404])
    expect((await visitor(path)).status).toBe(404)
    expect(await users().countDocuments()).toBe(initialUsers)
    expect(await userSessions().countDocuments()).toBe(initialSessions)
    expect((await teams().findOne({ _id: team }))?.members).toHaveLength(2)
    const row = await shares().findOne({ _id: invitation.guest.id })

    expect(row?.inviteHash).toBeUndefined()
    expect(row?.sessionHash).toHaveLength(64)
    expect(JSON.stringify(row)).not.toContain(rawToken)
  })

  test('every guest action keeps name and time', async () => {
    await publish()
    const guest = await accept(
      await invite({ name: 'Ari', rights: PRESETS.comment, limits: { daily: 1 } }),
    )
    const other = await accept(await invite({ name: 'Lee', rights: PRESETS.comment }))

    for (let i = 0; i < 2; i++) {
      expect((await visitor(guest.path, guest)).status).toBe(200)
      expect((await visitor(`${guest.path}/files/0`, guest)).status).toBe(200)
    }
    expect((await send(guest, 'Private feedback')).status).toBe(303)
    expect((await send(guest, 'Another note')).status).toBe(429)
    expect((await send(guest, 'Request', 'request')).status).toBe(404)
    const otherMessages = await (await visitor(`${other.path}/messages`, other)).text()

    expect(otherMessages).not.toContain('Private feedback')
    await ownerCall('PATCH', `/guests/${guest.id}`, { rights: PRESETS.collaborate })
    await revoke(guest.id)
    const { activity } = await readOwner()
    const actions = activity.filter((item) => item.shareId === guest.id)

    expect(actions.map((event) => event.action).sort((a, b) => a.localeCompare(b))).toEqual([
      'comment',
      'denied',
      'enter',
      'file',
      'invite',
      'list',
      'quota',
      'revoke',
      'update',
    ])
    expect(activity.some((item) => item.action === 'publish' && item.by === 'owner')).toBe(true)

    for (const event of actions) {
      expect(event.guestName).toBe('Ari')
      expect(new Date(event.firstAt).getTime()).toBeLessThanOrEqual(
        new Date(event.lastAt).getTime(),
      )
      expect(event.count).toBe(event.action === 'list' || event.action === 'file' ? 2 : 1)
    }
  })

  test('no content when the audit cannot be written', async () => {
    await publish()
    const access = await invite({ name: 'Ari', rights: PRESETS.comment })
    const guest = await accept(access)
    const unspent = await invite()

    await db().command({
      collMod: EVENT_COLLECTION,
      validator: { teamId: { $ne: team.toHexString() } },
    })
    try {
      const response = await visitor(`${guest.path}/files/0`, guest)

      expect(response.status).toBe(503)
      expect(await response.text()).not.toContain(everyday)
      expect((await send(guest, 'Roll back this message')).status).toBe(503)
      const deniedEntry = await visitor(entry(unspent.url), { method: 'POST' })

      expect(deniedEntry.status).toBe(503)
      expect(deniedEntry.headers.has('set-cookie')).toBe(false)
      expect((await visitor(entry(unspent.url))).status).toBe(200)
      expect((await shares().findOne({ _id: guest.id }))?.used.total).toBe(0)
    } finally {
      await db().command({ collMod: EVENT_COLLECTION, validator: {} })
    }
  })

  test('only the six guest routes exist and unknown rights are refused', async () => {
    expect(
      app.routes
        .filter((r) => r.path.startsWith('/mexerica-guest/') && r.method !== 'ALL')
        .map((r) => `${r.method} ${r.path}`)
        .filter((r, i, all) => all.indexOf(r) === i)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual([
      'GET /mexerica-guest/:id',
      'GET /mexerica-guest/:id/enter/:token',
      'GET /mexerica-guest/:id/files/:index',
      'GET /mexerica-guest/:id/messages',
      'POST /mexerica-guest/:id/enter/:token',
      'POST /mexerica-guest/:id/messages',
    ])
    for (const rights of [{ vault: true }, { request: true }, { content: 'true' }]) {
      const response = await ownerCall('POST', '/guests', { name: 'Ari', rights })

      expect(response.status).toBe(400)
    }
    expect((await ownerCall('GET', '', undefined, adminToken)).status).toBe(404)
    const { token: cli } = await mintCliToken({
      kind: 'personal',
      userId: owner.toHexString(),
      name: 'CLI test',
    })

    expect((await ownerCall('POST', '/guests', { name: 'Ari' }, cli)).status).toBe(403)
    const guest = await accept(await invite({ name: 'Ari' }))
    const invalid = await visitor(`${guest.path}/terminal`, guest)

    expect(invalid.status).toBe(404)
    expect((await visitor(guest.path, { ...guest, method: 'HEAD' })).status).toBe(404)
    expect((await visitor(`${guest.path}/files/0`, guest)).status).toBe(404)
    expect(await (await visitor(`${guest.path}/files/0`, guest)).text()).toBe(await invalid.text())
  })

  test('leaving the team, archiving, expiry and the switch end access', async () => {
    await publish()
    const guest = await accept(await invite())

    await agentConversations().updateOne({ sessionId }, { $set: { archivedAt: new Date() } })
    expect((await visitor(guest.path, guest)).status).toBe(404)
    await agentConversations().updateOne({ sessionId }, { $unset: { archivedAt: '' } })

    config.mexericaGuestFolders = false
    try {
      expect((await visitor(guest.path, guest)).status).toBe(404)
      expect((await ownerCall('GET')).status).toBe(404)
      expect((await visitor(folder)).status).toBe(404)
      const capability = folder.replace(sessionId, 'capabilities')

      expect(
        (await app.request(capability, { headers: { Authorization: `Bearer ${ownerToken}` } }))
          .status,
      ).toBe(404)
    } finally {
      config.mexericaGuestFolders = true
    }

    const expired = await accept(await invite())

    await shares().updateOne(
      { _id: expired.id },
      { $set: { expiresAt: new Date(Date.now() - DAY_MS) } },
    )
    expect((await visitor(expired.path, expired)).status).toBe(404)
    expect(await leaveTeam(team.toHexString(), owner.toHexString())).toBe('left')
    expect((await visitor(guest.path, guest)).status).toBe(404)
  })

  test('a returning member does not restore guests', async () => {
    await publish()
    const guest = await accept(await invite())
    const unopened = await invite()

    expect(
      await removeUserFromTeam(team.toHexString(), owner.toHexString(), admin.toHexString()),
    ).toBe('removed')
    expect(await addUserToTeam(team.toHexString(), owner.toHexString())).toBe(true)
    expect((await visitor(guest.path, guest)).status).toBe(404)
    expect((await visitor(entry(unopened.url))).status).toBe(404)
    expect((await readOwner()).guests.every((entry) => Boolean(entry.revokedAt))).toBe(true)
    expect(await versions().countDocuments({ sessionId })).toBe(0)
  })

  test('concurrent invitations respect the active cap and last revoke clears publication', async () => {
    await publish()
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => ownerCall('POST', '/guests', { name: `Guest ${i}` })),
    )

    expect(results.filter((res) => res.status === 201)).toHaveLength(10)
    expect(results.filter((res) => res.status === 409)).toHaveLength(2)
    const { guests } = await readOwner()

    expect((await revoke(guests[0]!.id)).status).toBe(200)
    expect((await readOwner()).version).not.toBeNull()
    for (const guest of guests.slice(1)) expect((await revoke(guest.id)).status).toBe(200)
    expect((await readOwner()).version).toBeNull()
  })

  test('POST is capped per caller without consuming the invitation', async () => {
    const invited = await invite({ name: 'Ari', rights: PRESETS.comment })
    const guest = await accept(invited)
    const caller = ++requests

    for (let i = 0; i < 10; i++) {
      expect(
        (
          await visitor(`${guest.path}/messages`, {
            ...guest,
            method: 'POST',
            caller,
            body: 'text=Hello',
          })
        ).status,
      ).toBe(303)
    }

    const remaining = await invite()
    const response = await visitor(entry(remaining.url), { method: 'POST', caller })

    expect(response.status).toBe(429)
    expect((await visitor(entry(remaining.url))).status).toBe(200)
  })
})
