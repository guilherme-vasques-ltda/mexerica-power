import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { sessionStopped } from '@/lib/agent/session-stopped'
import * as resources from '@/lib/agent/session-resource-lookup'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { bergaBrief } from '../brief'
import { briefPreferences, briefSignals } from '../brief-store'

import { missingNamedPart } from './detect'
import { changeMissedRequestReview, missedRequestReview } from './store'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const owner = new ObjectId().toHexString()
const teammate = new ObjectId().toHexString()
const team = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()
const scope = { teamId: team, userId: owner }
const separate = { teamId: otherTeam, userId: owner }
const now = new Date('2026-12-29T15:00:00Z')
const first = 'Compare preços e multas.'
const partial = 'Estes são os preços da opção A e da opção B.'
const complete = 'As penalidades dependem da duração do contrato.'
const key = (label: string) => `${team}-${label}`
const base = {
  ...scope,
  title: '',
  firstMessage: '',
  createdAt: now,
  lastActiveAt: now,
  messageCount: 0,
}

test('only a clear two-part request with evidence for exactly one part is suggested', () => {
  expect(missingNamedPart(first, [partial])).toBe('multas')
  expect(missingNamedPart(first, [partial, complete])).toBeUndefined()
  expect(
    missingNamedPart(first, ['Encontrei os preços. Posso trazer o restante amanhã.']),
  ).toBeUndefined()
  expect(
    missingNamedPart('Can you list prices and penalties?', [
      'Here are the prices for the two options.',
    ]),
  ).toBe('penalties')
  expect(
    missingNamedPart('Compare prices and fees.', ['Here are the prices for the two options.']),
  ).toBeUndefined()
  expect(
    missingNamedPart('Compare prices and penalties or terms.', [
      'Here are the prices for the two options.',
    ]),
  ).toBeUndefined()
  expect(missingNamedPart(first, ['Encontrei vários detalhes sobre o contrato.'])).toBeUndefined()
})

test.each([
  'Entregarei o restante às 17h.',
  'Retorno às 17h com os detalhes.',
  'Estou conferindo o restante.',
  'Já criei uma tarefa para conferir o restante.',
  'I’ll deliver the rest at five.',
  'I’m checking the rest.',
  'I already created a task for the rest.',
  'Entregaré lo que falta a las cinco.',
  'Ya creé una tarea para los detalles.',
])('an explicit continuation or tracked action stays out: %s', (continuation) => {
  expect(missingNamedPart(first, [`Os preços são R$ 10 e R$ 20. ${continuation}`])).toBeUndefined()
})

async function insertConversation(sessionId: string, fields: Partial<AgentConversation> = {}) {
  await agentConversations().insertOne({ ...base, sessionId, ...fields })
}

async function insertTeam(id: string) {
  await teams().insertOne({
    _id: new ObjectId(id),
    name: 'Review fixture',
    avatarUrl: '',
    ownerID: new ObjectId(owner),
    contactEmails: [],
    createdAt: now,
    updatedAt: now,
    members: [owner, teammate].map((userId) => ({
      userId: new ObjectId(userId),
      role: 'EDITOR',
      joinedAt: now,
    })),
  })
}

async function message(
  room: string,
  bot: string,
  index: number,
  text: string,
  person?: string,
  extra: Partial<AgentMessage> = {},
) {
  const id = `${room}-${index}`

  await agentMessages().insertOne({
    userId: owner,
    sessionId: room,
    messageId: id,
    index,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      sender: person
        ? { type: 'user', id: person, displayName: 'Pessoa' }
        : { type: 'agent', id: bot, displayName: 'Agente' },
      source: person ? 'nuphos' : 'agent.thread',
      sentAt: now.toISOString(),
      ...(!person ? { sourceSessionId: bot } : {}),
    },
    ...(person ? { signedInPostId: id } : {}),
    createdAt: now,
    updatedAt: now,
    ...extra,
  })
}

async function example(label: string, fields: Partial<AgentConversation> = {}, asker = owner) {
  const room = key(label)
  const bot = key(`${label}-agent`)

  await insertConversation(bot, { teamId: fields.teamId ?? team, avatar: 'a1' })
  await insertConversation(room, {
    kind: 'channel',
    generalAccess: 'none',
    agentSessionIds: [bot],
    messageCount: 2,
    ...fields,
  })
  await message(room, bot, 0, first, asker)
  await message(room, bot, 1, partial)

  return { room, bot }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('private earlier requests', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')

    await connectDb()
    await Promise.all([insertTeam(team), insertTeam(otherTeam)])
  })

  afterAll(async () => {
    const filter = { teamId: { $in: [team, otherTeam] } }

    await Promise.all([
      agentConversations().deleteMany(filter),
      agentMessages().deleteMany({ userId: owner }),
      briefPreferences().deleteMany(filter),
      briefSignals().deleteMany(filter),
      teams().deleteMany({ _id: { $in: [new ObjectId(team), new ObjectId(otherTeam)] } }),
    ])
    await closeDb()
  })

  test('consent, rechecking, dismissal and isolation across owner, team and conversation', async () => {
    const candidate = await example('partial')
    const laterAnswered = await example('later-answered')
    const cancelled = await example('cancelled')
    const stopped = await example('stopped-agent')
    const reserved = await example('reserved-chat')
    const noConsentOutside = await example('other-team', { teamId: otherTeam })

    await message(laterAnswered.room, laterAnswered.bot, 2, complete)
    await message(cancelled.room, cancelled.bot, 2, 'Pode cancelar o pedido.', owner)
    sessionStopped(owner, stopped.bot)
    await agentConversations().updateOne(
      { sessionId: reserved.bot },
      { $set: { reservedFromBots: true } },
    )
    await example('group', { group: true })
    await example('shared', { participantIds: [teammate] })
    await example('third-party', {}, teammate)

    expect(await missedRequestReview(scope, now)).toEqual({ enabled: false, items: [] })
    await changeMissedRequestReview(scope, { enabled: true }, now)
    const shown = await missedRequestReview(scope, now)

    expect(shown.items).toHaveLength(1)
    const item = shown.items[0]!
    const action = { id: item.id, conversationId: candidate.room }

    expect(item).toMatchObject({ conversationId: candidate.room, quote: first, missing: 'multas' })
    expect(await missedRequestReview(scope, now)).toEqual(shown)
    expect(await missedRequestReview(separate, now)).toEqual({ enabled: false, items: [] })
    await changeMissedRequestReview(separate, { enabled: true }, now)
    expect(
      (await missedRequestReview(separate, now)).items.map(({ conversationId }) => conversationId),
    ).toEqual([noConsentOutside.room])
    await expect(
      changeMissedRequestReview(separate, { ...action, choice: 'resume' }, now),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      changeMissedRequestReview({ ...scope, userId: teammate }, { ...action, choice: 'open' }, now),
    ).rejects.toMatchObject({ status: 404 })

    const opened = await changeMissedRequestReview(scope, { ...action, choice: 'resume' }, now)

    expect(opened).toEqual({ selected: item })
    expect(await agentMessages().countDocuments({ sessionId: candidate.room })).toBe(2)
    await changeMissedRequestReview(scope, { enabled: false }, now)
    expect(await missedRequestReview(scope, now)).toEqual({ enabled: false, items: [] })
    await expect(
      changeMissedRequestReview(scope, { ...action, choice: 'resume' }, now),
    ).rejects.toMatchObject({ status: 404 })
    await changeMissedRequestReview(scope, { enabled: true }, now)
    const resolved = await example('resolved')

    await message(resolved.room, resolved.bot, 2, complete)
    expect((await missedRequestReview(scope, now)).items.map(({ id }) => id)).toEqual([item.id])
    await agentConversations().updateOne(
      { sessionId: candidate.room },
      { $set: { generalAccess: 'view' } },
    )
    await expect(
      changeMissedRequestReview(scope, { ...action, choice: 'open' }, now),
    ).rejects.toMatchObject({ status: 404 })
    await agentConversations().updateOne(
      { sessionId: candidate.room },
      { $set: { generalAccess: 'none' } },
    )
    await changeMissedRequestReview(scope, { ...action, choice: 'dismissed' }, now)
    expect((await missedRequestReview(scope, now)).items).toEqual([])
    await changeMissedRequestReview(scope, { enabled: false }, now)
    await changeMissedRequestReview(scope, { enabled: true }, now)
    expect((await missedRequestReview(scope, now)).items).toEqual([])
  })

  test('the model brief omits reserved decision counts, work, links and pull request titles', async () => {
    // The normal resource recheck is irrelevant here. Our fixture grants both links.
    const access = spyOn(resources, 'resourceCredentialAllowed').mockResolvedValue(true)

    try {
      const secret = key('reserved-root')
      const hiddenTask = key('hidden-task')
      const publicTask = key('public-task')
      const report = { status: 'blocked', at: now }
      const decision = { askedAt: now.toISOString() }

      await insertConversation(secret, { avatar: 'a1', reservedFromBots: true })
      await insertConversation(hiddenTask, {
        parentSessionId: secret,
        taskReport: report,
        inputRequests: [decision],
        linkedResources: [
          {
            key: 'fixture-pr',
            provider: 'github',
            title: 'Reserved pull request',
            state: 'open',
            health: 'conflict',
          },
        ],
      } as never)
      await insertConversation(publicTask, {
        taskReport: report,
        inputRequests: [{ askedAt: new Date(now.getTime() + 1000).toISOString() }],
      } as never)
      await briefPreferences().updateOne(scope, {
        $set: { ...scope, digest: true, git: true, timeZone: 'UTC', updatedAt: now },
      })
      await briefSignals().insertOne({
        ...scope,
        kind: 'git',
        source: 'git',
        consentRevision: 0,
        key: 'fixture-pr',
        resourceKey: 'fixture-pr',
        sessionId: hiddenTask,
        receivedAt: now,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + 60_000),
      })
      const model = await bergaBrief(scope, { language: 'en', now, forAgent: true })

      expect(JSON.stringify(model)).not.toContain(hiddenTask)
      expect(JSON.stringify(model)).not.toContain('Reserved pull request')
      expect(model.items.find(({ kind }) => kind === 'decisions')?.id).toStartWith('decisions.1-')
      expect(model.items.find(({ id }) => id.startsWith('digest.'))?.detail).toContain('Blocked: 1')
      expect((await briefPreferences().findOne(scope))?.digestState).toBeUndefined()

      const person = await bergaBrief(scope, { language: 'en', now })

      expect(JSON.stringify(person)).toContain(hiddenTask)
      expect(JSON.stringify(person)).toContain('Reserved pull request')
      expect(person.items.find(({ kind }) => kind === 'decisions')?.id).toStartWith('decisions.2-')
      expect(person.items.find(({ id }) => id.startsWith('digest.'))?.detail).toContain(
        'Blocked: 2',
      )
    } finally {
      access.mockRestore()
    }
  })
})
