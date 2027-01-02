// What a project's people share with one another (MEP-3041), through the page's own routes.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { systemSender } from '@/lib/agent/message-system-sender'
import { reminders } from '@/lib/agent/reminders'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { devices, items as vaultItems } from '@/lib/vault'

import { joinAgentWriting } from '../../chrome-extension/agent-wrote'
import { stampChromeAsk } from '../../chrome-extension/asker'
import { withAskedBy } from '../../own-request/mark'
import { asAgent } from '../../reserved-bots/scope'
import { PROJECT_VAULT_TEAM_DATA } from '../../team-data/projects-data'
import { vaultOpenings } from '../../vault-openings/store'
import { beforeVaultSteer, openForTurn } from '../../vault-openings/turn'
import { createProjectRoutes } from '../routes'
import { mongoProjectStore, projects } from '../store'

import { passesShared, vaultGate } from './gate'
import { chooseVaultItems, keepVaultOfViewers, vaultChoices } from './store'

import type { OpeningHost } from '../../vault-openings/close'
import type { ProjectDoc } from '../schema'
import type { TeamAuthVariables } from '@/middleware/auth'

const database = Boolean(process.env.TEST_MONGODB_URI)
const teamId = new ObjectId().toHexString()
const [ana, bruno, carla] = [0, 1, 2].map(() => new ObjectId().toHexString()) as [
  string,
  string,
  string,
]
const everyone = [ana, bruno, carla]
const long = new Date('2026-01-01T00:00:00Z')
const now = () => new Date().toISOString()

const said = (id: string, over: object = {}) => ({
  version: 1,
  source: 'nuphos',
  sender: { type: 'user', id, displayName: 'x' },
  sentAt: now(),
  ...over,
})
const fromAgent = (sessionId: string, over: object = {}) => ({
  version: 1,
  source: 'agent.thread',
  sender: { type: 'agent', id: sessionId, displayName: 'x' },
  sourceSessionId: sessionId,
  sentAt: now(),
  ...over,
})

type View = {
  before: boolean
  items: { id: string; name: string; on: boolean; added?: true }[]
  audience: { team: boolean; version: string; people: string[] }
  shared: { id: string; on: boolean; mine: boolean; ownerName: string; waiting: string[] }[]
}

describe.skipIf(!database)('Projects • Vault items shared with who sees the project', () => {
  let loja: ProjectDoc
  let key: string
  let who: { userId: string; cli?: 'agent' | 'personal'; run?: boolean }

  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', teamId)
    c.set('userId', who.userId)
    c.set('teamRole', 'ADMINISTRATOR')
    c.set('sessionId', 's1')
    if (who.cli) c.set('cliToken', { id: 't1', kind: who.cli, name: 'cli' })
    if (who.run) c.set('agentRun', {} as never)
    await next()
  })
  app.route('/', createProjectRoutes({ notes: () => false, area: () => false, vault: () => true }))

  const place = (body: object) =>
    app.request(`/${loja._id}/vault/keys`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    })
  const page = async () => (await (await app.request(`/${loja._id}/vault`)).json()) as View
  const share = async (item = key) => {
    const { audience } = await page()

    return place({ item, to: 'shared', on: true, audience: audience.version })
  }
  const team = (rows: [string, Date][]) =>
    teams().updateOne(
      { _id: new ObjectId(teamId) },
      {
        $set: {
          members: rows.map(([id, joinedAt]) => ({
            userId: new ObjectId(id),
            role: 'EDITOR' as const,
            joinedAt,
          })),
        },
      },
      { upsert: true },
    )
  const change = async (over: Partial<ProjectDoc>) => {
    loja = { ...loja, ...over }
    await projects().updateOne({ _id: loja._id }, { $set: over })
    await keepVaultOfViewers(loja)
  }

  async function item(userId: string, name: string) {
    const _id = randomUUID()

    await vaultItems().insertOne({
      _id,
      userId,
      name,
      ciphertext: 'x',
      keys: [],
      createdAt: long,
      updatedAt: long,
    })

    return _id
  }
  async function talk(userId: string, over: object = {}) {
    const sessionId = randomUUID()

    await agentConversations().insertOne({
      sessionId,
      teamId,
      userId,
      mexericaProjectId: loja._id,
      ...over,
    } as never)

    return sessionId
  }
  const begin = async (
    sessionId: string,
    messages: { metadata?: unknown; actorUserId?: string }[],
    resumed = false,
  ) => {
    const talking = await agentConversations().findOne({ sessionId })
    const turnKey = randomUUID()

    await agentConversations().updateOne(
      { sessionId },
      { $set: { claudeCodePreviewContext: { activeTurnKey: turnKey } } },
    )
    await stampChromeAsk(
      { sessionId, teamId, turnKey, userId: talking!.userId, resumed },
      messages as never,
    )

    return sessionId
  }
  /** What of Ana's and Bruno's the running turn may use. */
  const open = async (sessionId: string) => {
    const { userId } = (await agentConversations().findOne({ sessionId }))!
    const gate = await vaultGate({ userId, teamId, sessionId })
    const refs = ['LOJA', 'BANCO'].map((name) => ({ owner: ana, item: name }))
    const passes = await gate!.items(refs)

    return refs.filter((_, at) => passes[at]).map((ref) => ref.item)
  }
  const askedBy = async (writer: string, agentOf = bruno) =>
    open(await begin(await talk(agentOf), [{ metadata: said(writer) }]))

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    await users().insertMany(
      everyone.map((id, at) => ({
        _id: new ObjectId(id),
        name: ['Ana', 'Bruno', 'Carla'][at],
        email: `${id}@example.invalid`,
        createdAt: long,
      })) as never,
    )
  })
  const clean = () =>
    Promise.all([
      vaultChoices().deleteMany({}),
      projects().deleteMany({ teamId }),
      agentConversations().deleteMany({ teamId }),
      agentMessages().deleteMany({ userId: { $in: everyone } }),
      reminders().deleteMany({ teamId }),
      vaultItems().deleteMany({ userId: { $in: everyone } }),
      vaultOpenings().deleteMany({ teamId }),
      devices().deleteMany({ userId: { $in: everyone } }),
    ])

  beforeEach(async () => {
    await clean()
    await team([
      [ana, long],
      [bruno, long],
      [carla, long],
    ])
    who = { userId: ana }
    loja = {
      _id: randomUUID(),
      teamId,
      name: 'Loja',
      folder: `loja-${randomUUID().slice(0, 8)}`,
      repos: [],
      instructions: '',
      visibility: 'members',
      memberIds: [bruno],
      createdBy: ana,
      revision: 1,
      createdAt: long,
      updatedAt: long,
    }
    await mongoProjectStore.insert(loja)
    key = await item(ana, 'LOJA')
    await item(ana, 'BANCO')
  })
  afterAll(async () => {
    await clean()
    await users().deleteMany({ _id: { $in: everyone.map((id) => new ObjectId(id)) } })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await closeDb()
  })

  test('sharing one with no choice before lets that one through, and no other', async () => {
    expect(await askedBy(bruno)).toEqual([])
    const shared = (await (await share()).json()) as View

    expect(shared.shared).toMatchObject([{ id: key, on: true, mine: true, waiting: [] }])
    expect(shared.audience).toMatchObject({ team: false })
    expect(new Set(shared.audience.people)).toEqual(new Set(['Ana', 'Bruno']))
    expect((await vaultChoices().findOne({ userId: ana }))?.items).toEqual([])
    expect(await askedBy(bruno)).toEqual(['LOJA'])
    expect(await askedBy(ana, ana)).toEqual(['LOJA'])
  })

  test('whoever had everything as before keeps the rest, for them alone', async () => {
    await vaultChoices().insertOne({
      _id: 'will-be-replaced',
      teamId,
      projectId: loja._id,
      userId: ana,
      at: long,
    })
    const { _id, ...row } = (await vaultChoices().findOne({ userId: ana }))!

    await vaultChoices().deleteMany({})
    await chooseVaultItems({ teamId, projectId: loja._id, userId: ana }, [])
    await vaultChoices().updateOne({ userId: ana }, { $set: { at: row.at }, $unset: { items: '' } })
    expect((await page()).before).toBe(true)
    expect(await askedBy(bruno)).toEqual(['LOJA', 'BANCO'])
    await share()
    expect(await askedBy(bruno)).toEqual(['LOJA'])
    expect(await askedBy(ana, ana)).toEqual(['LOJA', 'BANCO'])
  })

  test('everyone in the turn has to see the project, at the start or in the middle', async () => {
    await share()
    const both = await begin(await talk(ana), [
      { metadata: said(ana) },
      { metadata: said(bruno), actorUserId: bruno },
    ])

    expect(await open(both)).toEqual(['LOJA'])
    expect(await open(await begin(await talk(ana), [{ metadata: said(carla) }]))).toEqual([])
    expect(
      await open(await begin(await talk(ana), [{ metadata: said(ana), actorUserId: carla }])),
    ).toEqual([])
    const turn = { userId: ana, teamId, sessionId: both }
    const ref = { owner: ana, item: 'LOJA' }

    expect(await passesShared(turn, ref, said(bruno) as never)).toBe(true)
    expect(await passesShared(turn, ref, said(carla) as never)).toBe(false)
  })

  test('the Agent’s own person has to see the project too', async () => {
    await share()
    expect(await askedBy(bruno, carla)).toEqual([])
  })

  test('a post in a chat of the turn counts as soon as it is there', async () => {
    await share()
    const chat = await talk(ana, { kind: 'channel' })
    const room = await begin(await talk(ana), [{ metadata: said(ana) }])
    const post = (index: number, id: string) =>
      agentMessages().insertOne({
        sessionId: chat,
        userId: ana,
        messageId: randomUUID(),
        index,
        role: 'user',
        parts: [],
        metadata: said(id),
      } as never)

    await agentConversations().updateOne(
      { sessionId: room },
      { $set: { 'mexericaChromeAsks.0.chats': [{ id: chat, from: 0 }] } },
    )
    await post(0, bruno)
    expect(await open(room)).toEqual(['LOJA'])
    await post(1, carla)
    expect(await open(room)).toEqual([])
  })

  test('words from outside, an unknown writer or a turn with no record close it', async () => {
    await share()
    for (const metadata of [
      systemSender('github', 'GitHub'),
      systemSender('mexerica-webhook:1', 'x'),
      withAskedBy(systemSender('meeting:1', 'x'), ana),
      said(ana, { source: 'slack' }),
      said(ana, { source: 'discord', unattested: true }),
      { ...withAskedBy(systemSender('trigger:1', 'x'), ana), askedByOthers: true },
      undefined,
    ])
      expect(await open(await begin(await talk(ana), [{ metadata }]))).toEqual([])
    const unknown = await begin(await talk(ana), [{ metadata: said(ana) }])

    await agentConversations().updateOne(
      { sessionId: unknown },
      { $unset: { 'mexericaChromeAsks.0.people': '' } },
    )
    expect(await open(unknown)).toEqual([])
  })

  test('a message an Agent writes with its person’s access closes it: who asked is not known', async () => {
    await share()
    const person = await createMessageMetadata(ana, 'nuphos')
    const token = { id: 't1', kind: 'agent' as const, name: 'Bot' }
    const written = async (cli?: typeof token) => {
      let metadata: object = {}

      await asAgent(
        { req: { method: 'POST', path: '/agent/chat' }, set: () => undefined } as never,
        { observer: '', userId: ana, teamId },
        async () => {
          metadata = await createMessageMetadata(ana, 'nuphos', undefined, cli as never)
        },
      )

      return metadata
    }

    expect(await open(await begin(await talk(ana), [{ metadata: person }]))).toEqual(['LOJA'])
    for (const metadata of [
      // An agent token, a run's token, and the same message from before it was marked.
      await written(token),
      await written(),
      await createMessageMetadata(ana, 'nuphos', undefined, token as never),
    ]) {
      expect(await open(await begin(await talk(ana), [{ metadata }]))).toEqual([])
      const running = await begin(await talk(ana), [{ metadata: person }])

      expect(
        await passesShared(
          { userId: ana, teamId, sessionId: running },
          { owner: ana, item: 'LOJA' },
          metadata as never,
        ),
      ).toBe(false)
      const at = await agentConversations().findOne({ sessionId: running })

      // Once it joined, for the rest of the turn.
      await joinAgentWriting(
        running,
        at!.claudeCodePreviewContext!.activeTurnKey,
        metadata as never,
      )
      expect(await open(running)).toEqual([])
    }
  })

  test('what the app keeps for itself never passes, nor a key that changed hands', async () => {
    await share()
    const passes = async (owner: string, name: string) => {
      const sessionId = await begin(await talk(ana), [{ metadata: said(ana) }])

      return (await vaultGate({ userId: ana, teamId, sessionId }))!.items([{ owner, item: name }])
    }
    const KEPT = 'mexerica.project-notes.key'

    expect(await passes(ana, 'LOJA')).toEqual([true])
    await vaultItems().updateOne({ _id: key }, { $set: { userId: bruno } })
    expect(await passes(bruno, 'LOJA')).toEqual([false])
    await vaultItems().updateOne({ _id: key }, { $set: { userId: ana, name: KEPT } })
    expect(await passes(ana, KEPT)).toEqual([false])
  })

  test('a notice that joins the turn counts for whoever it follows', async () => {
    await share()
    const running = await begin(await talk(ana), [{ metadata: said(ana) }])
    const joined = (by: string) =>
      passesShared(
        { userId: ana, teamId, sessionId: running },
        { owner: ana, item: 'LOJA' },
        withAskedBy(systemSender('nuphos:decision', 'x'), by),
      )

    expect(await joined(bruno)).toBe(true)
    expect(await joined(carla)).toBe(false)
  })

  test('work handed on through Agents keeps who asked first', async () => {
    await share()
    for (const [writer, passes] of [
      [bruno, ['LOJA']],
      [carla, []],
    ] as const) {
      const first = await begin(await talk(ana, { mexericaProjectId: undefined }), [
        { metadata: said(writer) },
      ])
      const second = await begin(await talk(ana), [{ metadata: fromAgent(first) }])
      const third = await begin(await talk(ana), [{ metadata: fromAgent(second) }])

      expect(await open(second)).toEqual([...passes])
      expect(await open(third)).toEqual([...passes])
      // Resumed, or told something by the product, it still follows them.
      await begin(third, [], true)
      expect(await open(third)).toEqual([...passes])
    }
    const gone = await begin(await talk(ana), [{ metadata: fromAgent(randomUUID()) }])

    expect(await open(gone)).toEqual([])
    const first = await begin(await talk(ana), [{ metadata: said(ana) }])
    const marked = await begin(await talk(ana), [
      { metadata: fromAgent(first, { askedByOthers: true }) },
    ])

    expect(await open(marked)).toEqual([])
  })

  test('a reminder or an automation counts for whoever made it', async () => {
    await share()
    const from = async (writer: string) => {
      const room = await begin(await talk(ana), [{ metadata: said(writer) }])
      const _id = new ObjectId()

      await reminders().insertOne({
        _id,
        userId: ana,
        teamId,
        sessionId: room,
        createdBy: 'conversation',
        createdAt: new Date(),
      } as never)

      return open(
        await begin(await talk(ana), [
          { metadata: systemSender(`scheduled-work:${_id.toHexString()}`, 'x') },
        ]),
      )
    }
    const fired = async (by: string) =>
      open(
        await begin(await talk(ana), [
          { metadata: withAskedBy(systemSender('trigger:1', 'x'), by) },
        ]),
      )

    expect(await from(bruno)).toEqual(['LOJA'])
    expect(await from(carla)).toEqual([])
    expect(await fired(bruno)).toEqual(['LOJA'])
    expect(await fired(carla)).toEqual([])
  })

  test('who comes to see the project waits for another yes; a team project takes who joins', async () => {
    await share()
    await change({ memberIds: [bruno, carla] })
    expect(await askedBy(carla)).toEqual([])
    expect((await page()).shared[0]?.waiting).toEqual(['Carla'])
    who = { userId: carla }
    expect((await page()).shared).toEqual([])
    who = { userId: ana }
    await share()
    expect(await askedBy(carla)).toEqual(['LOJA'])
    // Out and in again: another yes.
    await change({ memberIds: [bruno] })
    await change({ memberIds: [bruno, carla] })
    expect(await askedBy(carla)).toEqual([])
    await change({ visibility: 'team', memberIds: [] })
    expect(await askedBy(carla)).toEqual([])
    await share()
    await team([
      [ana, long],
      [bruno, long],
      [carla, new Date(Date.now() + 1000)],
    ])
    expect(await askedBy(carla)).toEqual(['LOJA'])
  })

  test('someone who left the team and came back waits, in a list; an owner who did shares nothing', async () => {
    await share()
    const later = new Date(Date.now() + 1000)

    await team([
      [ana, long],
      [bruno, later],
    ])
    expect(await askedBy(bruno)).toEqual([])
    await team([
      [ana, later],
      [bruno, long],
    ])
    expect(await askedBy(bruno)).toEqual([])
    await team([
      [ana, new Date(0)],
      [bruno, long],
    ])
    expect(await askedBy(bruno)).toEqual(['LOJA'])
    await vaultChoices().updateOne({ userId: ana }, { $set: { 'shared.0.at': long } })
    await team([
      [ana, new Date(long.getTime() + 1)],
      [bruno, long],
    ])
    // Her own choice saved again does not bring the old sharing back.
    await place({ item: (await page()).items[0]!.id, to: 'own', on: true })
    await chooseVaultItems({ teamId, projectId: loja._id, userId: ana }, [])
    expect(await askedBy(bruno)).toEqual([])
  })

  test('sharing is refused when who sees it changed since the page said so', async () => {
    const { audience } = await page()

    await change({ memberIds: [bruno, carla] })
    const refused = await place({ item: key, to: 'shared', on: true, audience: audience.version })

    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('vault_audience_changed')
    expect((await place({ item: key, to: 'shared', on: true })).status).toBe(409)
    expect(await askedBy(bruno)).toEqual([])
  })

  test('turned off, moved to only mine or taken out, it stops; the Vault keeps it', async () => {
    await share()
    await place({ item: key, to: 'shared', on: false })
    expect(await askedBy(bruno)).toEqual([])
    who = { userId: bruno }
    expect((await page()).shared).toEqual([])
    who = { userId: ana }
    await place({ item: key, to: 'shared', on: true })
    expect(await askedBy(bruno)).toEqual(['LOJA'])
    await place({ item: key, to: 'own', on: true })
    expect(await askedBy(bruno)).toEqual([])
    expect(await askedBy(ana, ana)).toEqual(['LOJA'])
    await place({ item: key, to: 'own', on: false })
    expect((await page()).items.find(({ id }) => id === key)).toMatchObject({
      on: false,
      added: true,
    })
    await share()
    await place({ item: key, to: 'none', on: false })
    expect(await askedBy(bruno)).toEqual([])
    expect((await page()).shared).toEqual([])
    expect((await page()).items.find(({ id }) => id === key)?.added).toBeUndefined()
    expect(await vaultItems().countDocuments({ _id: key })).toBe(1)
  })

  test('an app from before this keeps what is shared when it saves its own choice', async () => {
    await share()
    const response = await app.request(`/${loja._id}/vault`, {
      method: 'PUT',
      body: JSON.stringify({ items: [] }),
      headers: { 'content-type': 'application/json' },
    })

    expect(response.status).toBe(200)
    expect(await askedBy(bruno)).toEqual(['LOJA'])
  })

  test('two changes at once both stay', async () => {
    const other = (await page()).items.find(({ name }) => name === 'BANCO')!.id
    const { version } = (await page()).audience

    await Promise.all(
      [key, other].map((id) => place({ item: id, to: 'shared', on: true, audience: version })),
    )
    expect(await askedBy(bruno)).toEqual(['LOJA', 'BANCO'])
  })

  test('only its owner, signed in to an app, changes it; nobody places what is not theirs', async () => {
    await share()
    const kept = await item(ana, 'mexerica.project-notes.k1')

    expect((await place({ item: kept, to: 'own', on: true })).status).toBe(404)
    for (const caller of [
      { userId: bruno },
      { userId: ana, cli: 'agent' as const },
      { userId: ana, cli: 'personal' as const },
      { userId: ana, run: true },
    ]) {
      who = caller
      for (const body of [
        { item: key, to: 'shared', on: false },
        { item: key, to: 'none', on: false },
      ])
        expect([403, 404]).toContain((await place(body)).status)
    }
    who = { userId: carla }
    expect((await app.request(`/${loja._id}/vault`)).status).toBe(404)
    expect(await askedBy(bruno)).toEqual(['LOJA'])
  })

  test('the account of someone let in leaves the lists of others', async () => {
    await share()
    await PROJECT_VAULT_TEAM_DATA.eraseAccount?.(bruno)
    expect((await vaultChoices().findOne({ userId: ana }))?.shared?.[0]?.with).toEqual([ana])
  })

  test('a message that joins the turn leaves it open only if its writer sees the project', async () => {
    await share()
    const room = await begin(await talk(ana), [{ metadata: said(ana) }])
    const asked: string[] = []
    const host: OpeningHost = {
      state: async () => 'ready',
      close: async ({ _id }) => asked.push(_id),
      renew: async () => true,
    }
    const turn = { userId: ana, teamId, sessionId: room }
    const conversation = { sessionId: room, userId: ana }

    await openForTurn(
      turn,
      { userId: ana, deviceId: 'mac' },
      { owner: ana, item: 'LOJA' },
      async () => '/cofre/x',
      host,
    )
    await beforeVaultSteer(conversation, said(bruno) as never, host)
    expect(asked).toEqual([])
    await expect(
      beforeVaultSteer(conversation, said(carla) as never, {
        ...host,
        state: async () => 'offline',
      }),
    ).rejects.toMatchObject({ code: 'runtime_steering_unavailable' })
    await beforeVaultSteer(conversation, said(carla) as never, host)
    expect(asked).toHaveLength(1)
    expect(await vaultOpenings().countDocuments({ sessionId: room })).toBe(0)
  })

  test('what is open goes at once when its owner takes it away', async () => {
    await share()
    const room = await begin(await talk(bruno), [{ metadata: said(bruno) }])
    const context = (await agentConversations().findOne({ sessionId: room }))!
      .claudeCodePreviewContext!
    const computer = { userId: bruno, deviceId: 'pc' }

    await devices().insertOne({
      _id: 'pc-key',
      userId: ana,
      state: 'enrolled',
      computer,
    } as never)
    await vaultItems().updateOne(
      { _id: key },
      { $set: { keys: [{ deviceId: 'pc-key', wrapped: 'x' }] } },
    )
    await vaultOpenings().insertOne({
      _id: 'aberta',
      teamId,
      sessionId: room,
      turnKey: context.activeTurnKey!,
      userId: bruno,
      computer,
      itemId: key,
      alone: true,
      openedAt: new Date(),
      checkedAt: new Date(),
      renewedAt: new Date(),
    })
    const other = (await page()).items.find(({ name }) => name === 'BANCO')!.id

    await place({ item: other, to: 'own', on: true })
    expect((await vaultOpenings().findOne({ _id: 'aberta' }))?.closing).toBeUndefined()
    // The computer is off: it is asked again until it answers, and the page says so.
    const off = (await (await place({ item: key, to: 'none', on: false })).json()) as object

    expect(off).toMatchObject({ closing: 1 })
    expect((await vaultOpenings().findOne({ _id: 'aberta' }))?.closing).toBe(true)
  })
})
