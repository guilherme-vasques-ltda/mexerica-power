// Public links of the Drive (MEP-2214): who makes one, what it opens and when it stops.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, withTransaction } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { requireAuth } from '@/middleware/auth'

import { storageContext } from '../bot-storage/context'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from '../bot-storage/routes'
import { storageFiles, storageSpaces, storageUsage } from '../bot-storage/store'

import { mongoProjectStore, projects } from '../projects/store'
import { deliverables, mongoDeliverableStore } from '../projects/deliverables/store'
import { deliverableVersions } from '../projects/deliverables/history'
import { decideApproval, readDeliverableVersion } from '../projects/deliverables/history-service'
import { createDeliverable } from '../projects/deliverables/service'

import { revokeDriveMembership } from './departure'
import { publicLinks } from './public-link-store'
import { waitingRequests } from './review-access'
import { guest } from './reviews'
import { documents } from './storage'

import type { DriveDoc, DriveInput } from './contract'
import type { BotStorageContext } from '../bot-storage/files'
import type { AgentConversation } from '@/lib/agent/db/shared'

const id = () => new ObjectId().toHexString()
const team = id()
const [owner, editor, viewer] = [id(), id(), id()] as const
const people = [owner, editor, viewer]
const sessions = new Map<string, string>()
const group = crypto.randomUUID()
const bot = crypto.randomUUID()
const teamDrive = `/teams/${team}/mexerica-storage`
const personal = `/teams/${team}/personal/mexerica-storage`
const groupDrive = `/channels/${group}/mexerica-storage`
const docs = `/teams/${team}/drive/documents`
const original = config.mexericaBotStorage
let root = ''
let ctx: BotStorageContext
const deps = { context: () => ctx }
const app = new Hono()
  .route('/mexerica-storage', createBotStorageObjectRoutes(deps))
  .route('/agent', new Hono().use('*', requireAuth).route('/', createBotStorageRoutes(deps)))
  .onError(errorHandler)

function call(user: string, path: string, method = 'GET', body?: unknown) {
  // A group is read as the member of its team.
  const query = path.startsWith('/channels/')
    ? `${path.includes('?') ? '&' : '?'}teamId=${team}`
    : ''

  return app.request(`/agent${path}${query}`, {
    method,
    headers: {
      Authorization: `Bearer ${sessions.get(user) ?? ''}`,
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

async function json<T>(request: Response | Promise<Response>, status = 200) {
  const res = await request
  const body: unknown = await res.json()

  expect(res.status, JSON.stringify(body)).toBe(status)

  return body as T
}

const write = (user: string, input: Partial<DriveInput>) =>
  json<DriveDoc>(
    call(user, docs, 'POST', {
      scope: 'personal',
      title: 'Doc',
      content: 'x',
      folder: '',
      template: false,
      ...input,
    }),
    201,
  )

type Link = { kind: string; item: string; id?: string; url?: string }

const share = (user: string, space: string, kind: string, item: string) =>
  call(user, `${space}/links`, 'POST', { kind, item })
const shared = async (user: string, space: string, kind: string, item: string) => {
  const { link } = await json<{ link: Link }>(share(user, space, kind, item), 201)

  return { id: link.id!, path: new URL(link.url!).pathname }
}
const links = async (user: string, space: string) =>
  (await json<{ links: Link[] }>(call(user, `${space}/links`))).links

type InventoryItem = Link & { name: string; folder: string; direct: boolean; via: string[] }
const inventory = async (user: string, space: string) =>
  (await json<{ items: InventoryItem[] }>(call(user, `${space}/links?inventory=true`))).items
// No Authorization anywhere below: this is anyone on the internet.
const visit = (path: string) => app.request(path, { headers: { 'Accept-Language': 'pt-BR' } })

async function upload(user: string, space: string, folder: string, name = 'a.txt', text = 'x') {
  const { file, upload: target } = await json<{ file: { id: string }; upload: { url: string } }>(
    call(user, `${space}/files`, 'POST', { folder, name, size: text.length }),
    201,
  )

  await app.request(new URL(target.url).pathname, { method: 'PUT', body: text })

  return file.id
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Drive public links on MongoDB', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use the test Mongo URI and a test database')
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'drive-links-'))
    const now = new Date()

    for (const user of people) {
      await users().insertOne({
        _id: new ObjectId(user),
        name: user,
        username: user,
        email: `${user}@example.invalid`,
        language: user === owner ? 'pt-BR' : 'en-US',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      sessions.set(user, await createUserSession(user))
    }
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Drive',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [
        { userId: new ObjectId(owner), role: 'ADMINISTRATOR', joinedAt: now },
        { userId: new ObjectId(editor), role: 'EDITOR', joinedAt: now },
        { userId: new ObjectId(viewer), role: 'VIEWER', joinedAt: now },
      ],
    })
  })

  beforeEach(async () => {
    config.mexericaBotStorage = {
      ...original,
      enabled: true,
      shared: true,
      dir: root,
      maxFileBytes: 1024,
      freeBytes: null,
      device: false,
      managed: null,
      s3: false,
      driveServerDisk: true,
      publicLinks: true,
      reviews: true,
    }
    ctx = storageContext()
    const chat = {
      teamId: team,
      userId: owner,
      title: 'Chat',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    }

    await agentConversations().insertMany([
      { ...chat, sessionId: group, kind: 'channel', group: true, participantIds: [editor] },
      { ...chat, sessionId: bot, generalAccess: 'none', avatar: 'x' },
    ] as unknown as AgentConversation[])
  })

  afterEach(async () => {
    config.mexericaBotStorage = original
    await publicLinks().deleteMany({ teamId: team })
    await documents().deleteMany({ teamId: team })
    await agentConversations().deleteMany({ teamId: team })
    await storageFiles().deleteMany({ teamId: team })
    await storageSpaces().deleteMany({ teamId: team })
    await storageUsage().deleteMany({ _id: { $in: people } })
  })

  afterAll(async () => {
    if (!root) return
    await deliverableVersions().deleteMany({ teamId: team })
    await deliverables().deleteMany({ teamId: team })
    await projects().deleteMany({ teamId: team })
    await teams().deleteMany({ _id: new ObjectId(team) })
    await userSessions().deleteMany({ userId: { $in: people } })
    await users().deleteMany({ _id: { $in: people.map((user) => new ObjectId(user)) } })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('the inventory follows independent direct and folder routes even after the last link ends', async () => {
    const doc = await write(owner, { title: 'Summer', folder: 'Campaign/Briefs' })
    const folder = await shared(owner, personal, 'folder', 'Campaign')
    const direct = await shared(owner, personal, 'document', doc.id)
    const future = await upload(owner, personal, 'Campaign/Briefs', 'Later.txt')
    const through = `${folder.path}/documents/${doc.id}`
    const readItem = async (id: string) =>
      (await inventory(owner, personal)).find((item) => item.item === id)
    const revoke = (id: string) => json(call(owner, `${personal}/links/${id}`, 'DELETE'))

    expect(await readItem(doc.id)).toMatchObject({
      name: 'Summer',
      folder: 'Campaign/Briefs',
      id: direct.id,
      direct: true,
      via: ['Campaign'],
    })
    expect(await readItem(future)).toMatchObject({
      name: 'Later.txt',
      direct: false,
      via: ['Campaign'],
    })
    expect((await visit(direct.path)).status).toBe(200)
    expect((await visit(through)).status).toBe(200)

    await revoke(direct.id)
    expect(await readItem(doc.id)).toMatchObject({ direct: false, via: ['Campaign'] })
    expect(await readItem(doc.id)).not.toHaveProperty('url')
    expect((await visit(direct.path)).status).toBe(404)
    expect((await visit(through)).status).toBe(200)
    await revoke(folder.id)
    expect(await inventory(owner, personal)).toEqual([])
    expect((await visit(through)).status).toBe(404)

    const secondDirect = await shared(owner, personal, 'document', doc.id)
    const secondFolder = await shared(owner, personal, 'folder', 'Campaign')

    await revoke(secondFolder.id)
    expect(await readItem(doc.id)).toMatchObject({ id: secondDirect.id, direct: true, via: [] })
    expect((await visit(`${secondFolder.path}/documents/${doc.id}`)).status).toBe(404)
    expect((await visit(secondDirect.path)).status).toBe(200)
    await revoke(secondDirect.id)
    expect(await inventory(owner, personal)).toEqual([])
    expect((await visit(secondDirect.path)).status).toBe(404)
    expect(await json(call(owner, `${docs}/${doc.id}`))).toMatchObject({ title: 'Summer' })
  })

  test('the inventory fences team and personal data and omits address and control for a viewer', async () => {
    const secondTeam = new ObjectId()
    const at = new Date()

    await teams().insertOne({
      _id: secondTeam,
      name: 'Other team',
      avatarUrl: '',
      ownerID: new ObjectId(editor),
      contactEmails: [],
      createdAt: at,
      updatedAt: at,
      members: [{ userId: new ObjectId(editor), role: 'ADMINISTRATOR', joinedAt: at }],
    })
    try {
      const teamDoc = await write(owner, { scope: 'team', title: 'Shared document' })
      const personalDoc = await write(owner, { title: 'Personal document' })
      const link = await shared(owner, teamDrive, 'document', teamDoc.id)
      const readOnly = await inventory(viewer, teamDrive)

      await shared(owner, personal, 'document', personalDoc.id)
      expect(readOnly).toEqual([
        {
          kind: 'document',
          name: 'Shared document',
          item: teamDoc.id,
          folder: '',
          direct: true,
          via: [],
        },
      ])
      expect(await inventory(editor, personal)).toEqual([])
      const groupDoc = await write(owner, { scope: 'group', ref: group, title: 'Group document' })

      await shared(owner, groupDrive, 'document', groupDoc.id)
      expect(await inventory(editor, groupDrive)).toMatchObject([
        { kind: 'document', name: 'Group document', direct: true },
      ])
      expect(await inventory(viewer, groupDrive)).toEqual([
        {
          kind: 'document',
          name: 'Group document',
          item: groupDoc.id,
          folder: '',
          direct: true,
          via: [],
        },
      ])
      await agentConversations().updateOne(
        { teamId: team, sessionId: group },
        { $set: { generalAccess: 'none' } },
      )
      expect((await call(viewer, `${groupDrive}/links?inventory=true`)).status).toBe(404)
      expect(
        await inventory(editor, `/teams/${secondTeam.toHexString()}/mexerica-storage`),
      ).toEqual([])
      expect(
        (
          await call(
            owner,
            `/teams/${secondTeam.toHexString()}/mexerica-storage/links?inventory=true`,
          )
        ).status,
      ).toBe(404)
      expect((await call(viewer, `${teamDrive}/links/${link.id}`, 'DELETE')).status).toBe(403)
      expect((await visit(link.path)).status).toBe(200)
    } finally {
      await storageSpaces().deleteMany({ teamId: secondTeam.toHexString() })
      await teams().deleteOne({ _id: secondTeam })
    }
  })

  async function issue(doc: string, version = 1) {
    const url = `${docs}/${doc}/review`

    await json(call(owner, url, 'POST', { action: 'invite', version }))
    const { review } = await json<{ review: { url: string; id: string } }>(call(owner, url))

    return { url, path: new URL(review.url).pathname, id: review.id }
  }
  const feedback = (path: string, text = 'Trocar a data') =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ text }).toString(),
    })
  const pending = (user: string, recover = true) =>
    json<{ items: { id: string; text: string; accepted?: boolean }[] }>(
      call(user, `/teams/${team}/drive/reviews${recover ? '?recover=true' : ''}`),
    )

  test('a renamed approved copy keeps the source while a changed body or revoked receipt loses approval', async () => {
    const projectId = crypto.randomUUID()
    const at = new Date()
    const deps = { projects: mongoProjectStore, store: mongoDeliverableStore, now: () => at }
    const actor = { teamId: team, userId: owner, role: 'ADMINISTRATOR' as const }

    await mongoProjectStore.insert({
      _id: projectId,
      teamId: team,
      name: 'Studio',
      folder: 'studio',
      repos: [],
      instructions: '',
      visibility: 'members',
      memberIds: [],
      createdBy: owner,
      revision: 1,
      createdAt: at,
      updatedAt: at,
    })
    const item = await createDeliverable(deps, actor, projectId, {
      kind: 'plan',
      folder: '',
      status: 'todo',
      content: 'first',
      title: 'Internal title',
    })

    await mongoDeliverableStore.update(team, projectId, item.id, 1, { content: 'agreed' }, at, {
      by: 'person',
      userId: owner,
    })
    await decideApproval(deps, actor, projectId, item.id, 2, null)
    const saved = await readDeliverableVersion(deps, actor, projectId, item.id, 2)
    const source = { projectId, deliverableId: item.id, revision: 2, receipt: saved.approval!.id }
    const input = {
      scope: 'personal' as const,
      title: 'Copy',
      content: 'agreed',
      template: false,
      folder: '',
      approvedSource: source,
    }

    expect((await call(editor, docs, 'POST', input)).status).toBe(404)
    expect((await call(owner, docs, 'POST', { ...input, content: 'not agreed' })).status).toBe(409)
    expect((await call(owner, docs, 'POST', { ...input, scope: 'team' })).status).toBe(403)
    const doc = await write(owner, input)

    expect(doc).not.toHaveProperty('approvedSource')
    const edit = (version: number, content: string) =>
      json(
        call(owner, `${docs}/${doc.id}`, 'PATCH', {
          version,
          change: { action: 'edit', title: 'Renamed', folder: '', content, template: false },
        }),
      )

    await edit(1, 'agreed')
    const first = await issue(doc.id, 2)
    const details = () =>
      json<{ review: { openedAt?: string; invitedAt: string } }>(call(owner, first.url))

    expect((await details()).review.openedAt).toBeUndefined()
    const html = await (await visit(first.path)).text()

    for (const hidden of [projectId, item.id, source.receipt, saved.title])
      expect(html).not.toContain(hidden)
    expect(html).toContain('Renamed')
    expect((await details()).review.openedAt).toBeString()
    await edit(2, 'different')
    expect((await feedback(first.path)).status).toBe(200)
    const earlier = (await pending(owner)).items[0]

    expect(earlier).toMatchObject({
      version: 2,
      current: 3,
      source: { title: 'Internal title', revision: 2, approved: true, edited: false },
    })
    expect(earlier).toHaveProperty('openedAt')
    expect(earlier).toHaveProperty('invitedAt')
    const second = await issue(doc.id, 3)

    expect((await feedback(second.path, 'More')).status).toBe(200)
    expect((await pending(owner)).items[0]).toMatchObject({
      version: 3,
      source: { revision: 2, approved: false, edited: true },
    })
    await decideApproval(deps, actor, projectId, item.id, 2, source.receipt)
    expect((await pending(owner)).items[1]).toMatchObject({
      source: { approved: false, edited: false },
    })
    await projects().updateOne({ _id: projectId }, { $set: { createdBy: editor } })
    expect((await pending(owner)).items[0]).not.toHaveProperty('source')
  })

  test('one guest, one revision and one human decision, no internal comments or new draft exposed', async () => {
    const doc = await write(owner, { scope: 'team' })
    const edit = (version: number, content: string) =>
      json(
        call(owner, `${docs}/${doc.id}`, 'PATCH', {
          version,
          change: {
            action: 'edit',
            title: 'Resultado',
            folder: '',
            content,
            template: false,
            automatic: version !== 1,
          },
        }),
      )

    await edit(1, 'versão 2')
    await json(
      call(owner, `${docs}/${doc.id}`, 'PATCH', {
        version: 2,
        change: { action: 'comment', text: 'privado' },
      }),
    )
    await edit(2, 'versão 3 <b>texto</b>')
    const { url, path } = await issue(doc.id, 3)

    await edit(3, 'versão 4')
    const html = await (await visit(path)).text()

    expect(html).toContain('versão 3 &lt;b&gt;texto&lt;/b&gt;')
    expect(html).not.toContain('versão 4')
    expect(html).not.toContain('privado')
    expect((await feedback(path)).status).toBe(200)
    expect((await feedback(path)).status).toBe(404)
    expect((await visit(path)).status).toBe(404)
    expect((await pending(viewer)).items).toHaveLength(0)
    const { items } = await pending(owner)

    expect(items).toMatchObject([{ version: 3, current: 4, text: 'Trocar a data' }])
    const normal = await json<DriveDoc>(call(owner, `${docs}/${doc.id}`))

    expect(normal.comments.map((c) => c.text)).toEqual(['privado'])
    expect(JSON.stringify(await documents().findOne({ _id: doc.id }))).not.toContain(
      'Trocar a data',
    )
    const decision = (user: string) =>
      call(user, `${url}?recover=true`, 'POST', { action: 'accept', id: items[0]!.id })

    expect((await decision(viewer)).status).toBe(404)
    const pair = await Promise.all([decision(owner), decision(editor)])

    expect(pair.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409])
    expect(await pair.find((r) => r.ok)!.json()).toMatchObject({
      version: 3,
      content: 'versão 3 <b>texto</b>',
      text: 'Trocar a data',
    })
    const [winner, other] = pair[0]!.ok ? [owner, editor] : [editor, owner]
    const followup = (user: string, action: 'recover' | 'prepared' | 'decline') =>
      call(user, url, 'POST', { action, id: items[0]!.id })

    expect((await pending(winner)).items).toMatchObject([{ id: items[0]!.id, accepted: true }])
    expect((await pending(winner, false)).items).toHaveLength(0)
    expect((await pending(other)).items).toHaveLength(0)
    expect((await followup(other, 'recover')).status).toBe(404)
    expect((await followup(other, 'prepared')).status).toBe(404)
    expect((await followup(winner, 'decline')).status).toBe(409)
    expect((await decision(winner)).status).toBe(409)

    await documents().updateOne({ _id: doc.id }, { $set: { archived: true } })
    expect((await followup(winner, 'recover')).status).toBe(404)
    expect((await pending(winner)).items).toHaveLength(0)
    await documents().updateOne({ _id: doc.id }, { $set: { archived: false } })

    const recovered = { version: 3, content: 'versão 3 <b>texto</b>', text: 'Trocar a data' }

    expect(await json(followup(winner, 'recover'))).toMatchObject(recovered)
    expect(await json(followup(winner, 'recover'))).toMatchObject(recovered)
    expect(JSON.stringify(await json(call(winner, `${docs}/${doc.id}`)))).not.toContain(
      'adjustment',
    )

    await json(followup(winner, 'prepared'))
    await json(followup(winner, 'prepared'))
    expect((await pending(winner)).items).toHaveLength(0)
    expect((await followup(winner, 'recover')).status).toBe(409)
  })

  const role = (user: string, value: 'EDITOR' | 'VIEWER') =>
    teams().updateOne(
      { _id: new ObjectId(team), 'members.userId': new ObjectId(user) },
      { $set: { 'members.$.role': value } },
    )
  const requested = async () => {
    const doc = await write(owner, { scope: 'team', content: 'agreed' })
    const { url, path } = await issue(doc.id)

    // Not over HTTP, where one address may only send a few a minute.
    await guest(ctx, path.split('/').at(-1)!, 'Trocar a data')
    const { id: request } = (await documents().findOne({ _id: doc.id }))!.comments.at(-1)!
    const act = (user: string, action: string, recover = true) =>
      call(user, `${url}${recover ? '?recover=true' : ''}`, 'POST', { action, id: request })

    return { doc: doc.id, request, act }
  }

  test('a request accepted by an older app can still be resumed', async () => {
    const { request, act } = await requested()

    await json(act(owner, 'accept', false))
    expect((await pending(owner, false)).items).toHaveLength(0)
    expect((await pending(owner)).items).toMatchObject([{ id: request, accepted: true }])
    expect((await pending(editor)).items).toHaveLength(0)
    expect(await json(act(owner, 'recover'))).toMatchObject({ content: 'agreed' })
  })

  test('a request waits for a new decision while whoever accepted it cannot manage the document', async () => {
    const { request, act } = await requested()

    try {
      await json(act(editor, 'accept'))
      expect((await act(owner, 'accept')).status).toBe(409)
      await role(editor, 'VIEWER')
      for (const recover of [true, false]) {
        const { items } = await pending(owner, recover)

        expect(items).toMatchObject([{ id: request, text: 'Trocar a data' }])
        expect(items[0]).not.toHaveProperty('accepted')
      }
      // The acceptance is not handed over: only a decision of one's own opens the draft.
      expect((await act(owner, 'recover')).status).toBe(404)
      expect((await act(owner, 'prepared')).status).toBe(404)
      expect((await act(editor, 'accept')).status).toBe(404)

      // Back before anyone decided: the acceptance is still the latest decision.
      await role(editor, 'EDITOR')
      expect((await pending(owner)).items).toHaveLength(0)
      expect((await act(owner, 'accept')).status).toBe(409)
      expect((await act(owner, 'decline')).status).toBe(409)
      expect((await pending(editor)).items).toMatchObject([{ id: request, accepted: true }])

      // Back after someone decided: the new decision stands.
      await role(editor, 'VIEWER')
      const pair = await Promise.all([act(owner, 'accept'), act(owner, 'decline')])

      expect(pair.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409])
      await role(editor, 'EDITOR')
      expect((await pending(editor)).items).toHaveLength(0)
      expect((await act(editor, 'recover')).status).toBe(404)
      expect((await act(editor, 'prepared')).status).toBe(404)
      expect((await pending(owner)).items).toHaveLength(pair[0]!.ok ? 1 : 0)
    } finally {
      await role(editor, 'EDITOR')
    }
  })

  test('a prepared request never comes back, and a declined one stays declined', async () => {
    const done = await requested()
    const refused = await requested()

    try {
      await json(done.act(editor, 'accept'))
      await json(done.act(editor, 'prepared'))
      await json(refused.act(editor, 'accept'))
      await teams().updateOne(
        { _id: new ObjectId(team) },
        { $pull: { members: { userId: new ObjectId(editor) } } },
      )
      expect((await pending(owner)).items).toMatchObject([{ id: refused.request }])
      expect((await done.act(owner, 'accept')).status).toBe(409)
      await json(refused.act(owner, 'decline'))
      expect((await pending(owner)).items).toHaveLength(0)
    } finally {
      await teams().updateOne(
        { _id: new ObjectId(team), 'members.userId': { $ne: new ObjectId(editor) } },
        {
          $push: {
            members: { userId: new ObjectId(editor), role: 'EDITOR', joinedAt: new Date() },
          },
        },
      )
    }
    expect((await pending(editor)).items).toHaveLength(0)
    expect((await refused.act(editor, 'recover')).status).toBe(404)
  })

  test('an accepted request out of reach shows as unavailable and can be finished', async () => {
    const lost = await requested()
    const old = await requested()

    await json(lost.act(owner, 'accept'))
    await json(old.act(owner, 'accept'))
    const { comments } = (await documents().findOne({ _id: lost.doc }))!

    await storageFiles().updateOne(
      { _id: comments[0]!.fileId! },
      { $set: { trashedAt: new Date() } },
    )
    await documents().updateOne({ _id: old.doc }, { $set: { 'head.version': 2 } })
    const { items } = await pending(owner)

    expect(new Set(items.map((item) => item.id))).toEqual(new Set([lost.request, old.request]))
    for (const item of items) expect(item).toMatchObject({ accepted: true, unavailable: true })
    expect((await old.act(owner, 'recover')).status).toBe(409)
    await json(lost.act(owner, 'prepared'))
    await json(old.act(owner, 'prepared'))
    expect((await pending(owner)).items).toHaveLength(0)
  })

  test('the list reads only the documents with a waiting request, among thousands', async () => {
    const waiting = await requested()
    const accepted = await requested()
    const prepared = await requested()

    await json(accepted.act(owner, 'accept'))
    await json(prepared.act(owner, 'accept'))
    await json(prepared.act(owner, 'prepared'))
    const { review: _review, ...row } = (await documents().findOne({ _id: waiting.doc }))!

    await documents().insertMany(
      Array.from({ length: 5000 }, () => ({ ...row, _id: crypto.randomUUID(), comments: [] })),
    )
    const { executionStats } = (await documents()
      .find(waitingRequests(team))
      .explain('executionStats')) as { executionStats: Record<string, number> }

    expect(executionStats).toMatchObject({ nReturned: 2, totalDocsExamined: 2 })
    expect((await pending(owner)).items).toHaveLength(2)
  }, 60_000)

  test('revoke, expire, decline and disable independently of ordinary reading', async () => {
    const doc = await write(owner, {})
    const normal = await shared(owner, personal, 'document', doc.id)
    const a = await issue(doc.id)

    await json(call(owner, a.url, 'POST', { action: 'revoke', id: a.id }))
    expect((await feedback(a.path)).status).toBe(404)
    const b = await issue(doc.id)

    await documents().updateOne({ _id: doc.id }, { $set: { 'review.expiresAt': new Date(0) } })
    expect((await visit(b.path)).status).toBe(404)
    const c = await issue(doc.id)

    expect((await feedback(c.path)).status).toBe(200)
    const { items } = await pending(owner)

    await json(call(owner, c.url, 'POST', { action: 'decline', id: items[0]!.id }))
    expect((await pending(owner)).items).toHaveLength(0)
    const d = await issue(doc.id)

    config.mexericaBotStorage = { ...config.mexericaBotStorage, reviews: false }
    expect((await visit(d.path)).status).toBe(404)
    expect((await feedback(d.path)).status).toBe(404)
    expect((await call(owner, d.url)).status).toBe(404)
    expect((await visit(normal.path)).status).toBe(200)
  })

  test('a file opens as a plain page and only downloads, whatever it holds', async () => {
    const script = '<script>alert(1)</script>'

    for (const name of [
      'page.html',
      'drawing.svg',
      'code.js',
      '<b>&.xhtml'.replaceAll(/[<>]/gu, ''),
    ]) {
      const file = await upload(owner, personal, 'Segredo', name, script)
      const { path } = await shared(owner, personal, 'file', file)
      const page = await visit(path)
      const html = await page.text()

      expect(page.status).toBe(200)
      expect(page.headers.get('x-robots-tag')).toBe('noindex, nofollow')
      expect(page.headers.get('content-security-policy')).toContain("default-src 'none'")
      expect(page.headers.get('referrer-policy')).toBe('no-referrer')
      expect(html).toContain('Baixar')
      for (const hidden of [script, 'Segredo', owner, team, 'Drive'])
        expect(html).not.toContain(hidden)
      const got = await visit(`${path}/files/${file}`)

      expect(got.headers.get('content-type')).toBe('application/octet-stream')
      expect(got.headers.get('content-disposition')).toStartWith('attachment;')
      expect(got.headers.get('x-content-type-options')).toBe('nosniff')
      expect(got.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
      expect(await got.text()).toBe(script)
    }
  })

  test('a name is shown as text, never as a tag', async () => {
    const doc = await write(owner, { title: '<img src=x onerror=alert(1)>', content: '# Oi' })
    const { path } = await shared(owner, personal, 'document', doc.id)
    const html = await (await visit(path)).text()

    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img')
    expect(html).not.toContain('# Oi')
    const got = await visit(`${path}/documents/${doc.id}`)

    expect(got.headers.get('content-disposition')).toEndWith('.md')
    expect(await got.text()).toBe('# Oi')
  })

  test('a folder shows what is inside it, also what comes later, and nothing outside it', async () => {
    const inside = await upload(owner, personal, 'Obra/Fotos', 'dentro.txt')
    const outside = await upload(owner, personal, 'Obra 2', 'fora.txt')
    const other = await write(owner, { title: 'Fora', folder: 'Obra 2' })
    const { path } = await shared(owner, personal, 'folder', 'Obra')
    const later = await write(owner, { title: 'Depois', folder: 'Obra/Textos/2026' })
    const top = await (await visit(path)).text()

    expect(top).toContain('Fotos/')
    expect(top).toContain('Textos/')
    expect(top).not.toContain('Obra 2')
    expect(await (await visit(`${path}?in=Fotos`)).text()).toContain('dentro.txt')
    expect(await (await visit(`${path}?in=${encodeURIComponent('Textos/2026')}`)).text()).toContain(
      'Depois.md',
    )
    expect((await visit(`${path}/files/${inside}`)).status).toBe(200)
    expect((await visit(`${path}/documents/${later.id}`)).status).toBe(200)
    for (const refused of [
      `/files/${outside}`,
      `/documents/${other.id}`,
      `/documents/${inside}`,
      '?in=..%2FObra%202',
      '?in=Nada',
    ])
      expect((await visit(path + refused)).status, refused).toBe(404)
  })

  test('a link follows its file and its folder when they are renamed', async () => {
    const file = await upload(owner, personal, 'Antes/Sub')
    const [one, folder, sub] = await Promise.all([
      shared(owner, personal, 'file', file),
      shared(owner, personal, 'folder', 'Antes'),
      shared(owner, personal, 'folder', 'Antes/Sub'),
    ])

    await json(call(owner, `${personal}/folders`, 'PATCH', { folder: 'Antes', to: 'Agora' }))
    for (const { path } of [one, folder, sub]) expect((await visit(path)).status).toBe(200)
    expect(
      (await links(owner, personal))
        .flatMap((l) => (l.kind === 'folder' ? [l.item] : []))
        .toSorted((a, b) => a.localeCompare(b)),
    ).toEqual(['Agora', 'Agora/Sub'])
  })

  test('turning a link off works at once, and a new one has another address', async () => {
    const file = await upload(owner, personal, '')
    const first = await shared(owner, personal, 'file', file)

    expect((await shared(owner, personal, 'file', file)).path).toBe(first.path)
    await json(call(owner, `${personal}/links/${first.id}`, 'DELETE'))
    expect((await visit(first.path)).status).toBe(404)
    expect((await visit(`${first.path}/files/${file}`)).status).toBe(404)
    const next = await shared(owner, personal, 'file', file)

    expect(next.path).not.toBe(first.path)
    expect((await visit(first.path)).status).toBe(404)
    config.mexericaBotStorage = { ...config.mexericaBotStorage, publicLinks: false }
    expect((await visit(next.path)).status).toBe(404)
    expect((await share(owner, personal, 'file', file)).status).toBe(404)
  })

  test('the trash and the archive turn links off for good', async () => {
    const file = await upload(owner, personal, 'Pasta')
    const doc = await write(owner, { folder: 'Pasta' })
    const [a, b] = await Promise.all([
      shared(owner, personal, 'file', file),
      shared(owner, personal, 'document', doc.id),
    ])

    await json(call(owner, `${personal}/files/${file}/trash`, 'POST'))
    const act = (action: string, expectedSequence: number) =>
      json<DriveDoc>(
        call(owner, `${docs}/${doc.id}`, 'PATCH', {
          version: 1,
          change: { action, expectedSequence },
        }),
      )
    const archived = await act('archive', 1)

    for (const { path } of [a, b]) expect((await visit(path)).status).toBe(404)
    expect((await share(owner, personal, 'file', file)).status).toBe(404)
    await json(call(owner, `${personal}/files/${file}/restore`, 'POST'))
    await act('restore', archived.sequence!)
    for (const { path } of [a, b]) expect((await visit(path)).status).toBe(404)
    expect(await links(owner, personal)).toEqual([])
    const folder = await shared(owner, personal, 'folder', 'Pasta')

    await json(call(owner, `${personal}/folders?folder=Pasta`, 'DELETE'))
    await json(call(owner, `${personal}/folders`, 'POST', { folder: 'Pasta' }), 201)
    expect((await visit(folder.path)).status).toBe(404)
  })

  test('only who may change the item makes a link or sees its address, and never for a Bot', async () => {
    const file = await upload(editor, teamDrive, 'Time')

    expect((await share(viewer, teamDrive, 'file', file)).status).toBe(403)
    const { id: made } = await shared(editor, teamDrive, 'file', file)

    expect(await links(viewer, teamDrive)).toEqual([{ kind: 'file', item: file }])
    expect((await call(viewer, `${teamDrive}/links/${made}`, 'DELETE')).status).toBe(403)
    expect((await share(editor, personal, 'file', file)).status).toBe(404)
    expect((await share(owner, `/bots/${bot}/mexerica-storage`, 'folder', 'gerados')).status).toBe(
      404,
    )
    const doc = await write(owner, { scope: 'group', ref: group, folder: 'Atas' })

    // An editor may change the group's folder, but not make public a document of someone else.
    expect((await share(editor, groupDrive, 'document', doc.id)).status).toBe(403)
    expect((await share(editor, groupDrive, 'folder', 'Atas')).status).toBe(403)
    const { path } = await shared(owner, groupDrive, 'folder', 'Atas')

    expect((await visit(path)).status).toBe(200)
    await agentConversations().updateOne({ sessionId: group }, { $set: { archivedAt: new Date() } })
    expect((await visit(path)).status).toBe(404)
  })

  test('who leaves the team leaves no link behind', async () => {
    const file = await upload(editor, teamDrive, 'Time')
    const { path } = await shared(editor, teamDrive, 'file', file)

    await withTransaction((session) => revokeDriveMembership(team, editor, session))
    expect((await visit(path)).status).toBe(404)
    expect(await publicLinks().countDocuments({ teamId: team })).toBe(0)
  })

  test('a file kept on a computer that is off is not available for now', async () => {
    const file = await upload(owner, personal, '')
    const { path } = await shared(owner, personal, 'file', file)

    await storageFiles().updateOne({ _id: file }, { $set: { state: 'unavailable' } })
    for (const at of [path, `${path}/files/${file}`]) {
      const page = await visit(at)

      expect(page.status).toBe(503)
      expect(await page.text()).toContain('Não disponível agora')
    }
  })
})
