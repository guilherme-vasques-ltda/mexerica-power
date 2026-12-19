// One simple event confirmed aloud, with the step, its Task, the permission and what waits for the
// yes all kept in a real MongoDB; only the calendar itself is a double. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { bergaRequests } from '@/mexerica/berga/dispatch-store'

import { voicePreferenceCollection } from '../speech-voices'

import { mongoDelegateStore } from './berga-delegate-store'
import { withDelegateCard } from './berga-delegate-voice'
import { createEventByVoice, eventByVoiceDeps } from './event-by-voice'
import { guardVoiceTurn } from './tool-guard'

import type { ChatBridge } from './chat'
import type { EventDeps } from './event-by-voice'

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const REQUEST = `request-${new ObjectId().toHexString()}`
const TASK = `task-${new ObjectId().toHexString()}`
const BOT = `bot-${new ObjectId().toHexString()}`
const BERGA = `berga-${new ObjectId().toHexString()}`
const CALL = 'call-fixture'
const ctx = { userId: OWNER, sessionId: TASK }
const event = {
  accountId: 'voice',
  calendarId: 'voice',
  title: 'Dentista',
  start: '2031-12-22T09:00:00-03:00',
  end: '2031-12-22T10:00:00-03:00',
  timeZone: 'America/Sao_Paulo',
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('one simple event by voice, as it is kept', () => {
  const switches = { ...config.mexericaVoice }
  const made: unknown[] = []
  const deps: EventDeps = {
    ...eventByVoiceDeps,
    waitMs: 400,
    lookMs: 5,
    onlyReads: () => Promise.resolve(false),
    member: () => Promise.resolve(1),
    calendar: () =>
      Promise.resolve({ accountId: 'account-1', calendarId: 'cal-own', name: 'Pessoal' }),
    create: (...args) => {
      made.push(args)

      return Promise.resolve({})
    },
  }
  /** The call, on a server of its own: it shares nothing with the turn but the database. */
  const call = () =>
    withDelegateCard(
      {
        waiting: () => Promise.resolve({ count: 0, ids: [], card: null }),
        find: () => Promise.resolve(null),
        allowOnce: () => Promise.resolve(false),
        denyOnce: () => Promise.resolve(false),
      } as unknown as ChatBridge,
      { id: CALL, userId: OWNER, sessionId: BERGA },
      { waits: mongoDelegateStore(), now: () => new Date() },
    )
  const yes = async () => {
    for (let tries = 0; tries < 60; tries++) {
      const { card } = await call().waiting()

      if (card) return call().allowOnce(card.waitId)
      await Bun.sleep(5)
    }

    return false
  }
  const requestOf = async () => (await bergaRequests().findOne({ _id: REQUEST }))!
  const clean = async () => {
    await bergaRequests().deleteMany({ userId: OWNER })
    await agentConversations().deleteMany({ userId: OWNER })
    await voicePreferenceCollection().deleteMany({ _id: OWNER })
  }

  beforeAll(connectDb)
  const seed = async () => {
    await clean()
    const now = new Date()

    await bergaRequests().insertOne({
      _id: REQUEST,
      userId: OWNER,
      teamId: TEAM,
      originSessionId: BERGA,
      voice: true,
      voiceCallId: CALL,
      turnKey: 'turn-1',
      stepsHash: 'hash',
      locale: 'pt-BR',
      title: 'x',
      status: 'running',
      steps: [
        {
          index: 0,
          key: 'berga:step',
          botId: BOT,
          title: 'x',
          prompt: 'marque o dentista',
          dependsOn: [],
          sessionId: TASK,
          status: 'running',
        },
      ],
      createdAt: now,
      updatedAt: now,
      deadlineAt: new Date(now.getTime() + 3_600_000),
    } as never)
    await agentConversations().insertOne({
      sessionId: TASK,
      userId: OWNER,
      teamId: TEAM,
      parentSessionId: BOT,
      voiceBorn: true,
      title: 'x',
      createdAt: now,
      lastActiveAt: now,
      firstMessage: '',
      messageCount: 0,
    } as never)
    await voicePreferenceCollection().insertOne({
      _id: OWNER,
      bergaDrive: {
        version: 1,
        teamId: TEAM,
        bots: [BOT],
        actions: ['event'],
        grantedAt: now,
        expiresAt: new Date(now.getTime() + 15 * 60_000),
        callId: CALL,
      },
      updatedAt: now,
    })
  }

  beforeEach(async () => {
    Object.assign(config.mexericaVoice, {
      berga: true,
      bergaActs: true,
      bergaActsFor: [`${TEAM}:${OWNER}`],
    })
    made.length = 0
    await seed()
  })
  afterAll(async () => {
    Object.assign(config.mexericaVoice, switches)
    await clean()
    await closeDb()
  })

  test('through the guard of a held turn: the yes creates it once, and the step gets no other', async () => {
    const calendarTool = {
      isError: true,
      content: [{ type: 'text' as const, text: 'the calendar’s own tool' }],
    }
    const [guarded] = guardVoiceTurn(
      [
        {
          definitions: [],
          handlers: () => ({
            calendar_create_event: () => Promise.resolve(calendarTool),
            calendar_update_event: () => Promise.resolve(calendarTool),
            calendar_delete_event: () => Promise.resolve(calendarTool),
            calendar_events: () => Promise.resolve(calendarTool),
            calendar_sources: () => Promise.resolve(calendarTool),
          }),
        },
      ],
      ctx,
      {
        held: () => Promise.resolve(true),
        berga: () => Promise.resolve(false),
        ownerChat: () => Promise.resolve(undefined),
        event: (who, args) => createEventByVoice(who, args, deps),
      },
    )
    const tools = guarded!.handlers(ctx as never)
    const asked = tools.calendar_create_event!(event)

    expect(await yes()).toBe(true)
    const result = await asked

    // Never the calendar's own tool: a path of its own.
    expect(result.isError, JSON.stringify(result.content)).toBeFalsy()
    expect(made).toHaveLength(1)
    expect(made[0]).toMatchObject([
      { teamId: TEAM, userId: OWNER },
      { accountId: 'account-1', calendarId: 'cal-own' },
      { title: 'Dentista', start: event.start, end: event.end, allDay: false },
      BOT,
    ])
    expect((await requestOf()).steps[0]?.voiceEvent).toStartWith('voice-event:')
    const kept = (await voicePreferenceCollection().findOne({ _id: OWNER }))?.bergaDrive

    expect(kept?.confirmed).toBe(1)
    expect(kept?.waiting).toBeUndefined()
    // Reading, changing and deleting stay refused in the same step, and none reaches the calendar.
    for (const name of [
      'calendar_update_event',
      'calendar_delete_event',
      'calendar_events',
      'calendar_sources',
    ]) {
      const other = await tools[name]!({ ...event, eventId: 'e1' })

      expect([name, JSON.stringify(other.content)]).toEqual([
        name,
        expect.stringContaining('live call'),
      ])
    }
    // The step set out to create its one event: a second is not even asked.
    const again = tools.calendar_create_event!(event)

    await Bun.sleep(30)
    expect((await call().waiting()).count).toBe(0)
    expect((await again).isError).toBe(true)
    expect(made).toHaveLength(1)
    // With the server switch off, as it ships, it is refused as every other tool is.
    Object.assign(config.mexericaVoice, { bergaActs: false })
    expect(JSON.stringify((await tools.calendar_create_event!(event)).content)).toContain(
      'live call',
    )
  })

  test('only the Task of a running step of a request confirmed aloud, born held under its Bot', async () => {
    const changes: [string, () => Promise<unknown>][] = [
      [
        'a request not made by voice',
        () => bergaRequests().updateOne({ _id: REQUEST }, { $unset: { voice: '' } }),
      ],
      [
        'no call heard a yes for it',
        () => bergaRequests().updateOne({ _id: REQUEST }, { $unset: { voiceCallId: '' } }),
      ],
      [
        'a request that is over',
        () => bergaRequests().updateOne({ _id: REQUEST }, { $set: { status: 'done' } } as never),
      ],
      [
        'a step that is over',
        () => bergaRequests().updateOne({ _id: REQUEST }, { $set: { 'steps.0.status': 'done' } }),
      ],
      [
        'another person’s request',
        () => bergaRequests().updateOne({ _id: REQUEST }, { $set: { userId: 'someone-else' } }),
      ],
      [
        'a Task not born held',
        () => agentConversations().updateOne({ sessionId: TASK }, { $unset: { voiceBorn: '' } }),
      ],
      [
        'a Task under another Bot',
        () =>
          agentConversations().updateOne(
            { sessionId: TASK },
            { $set: { parentSessionId: 'bot-2' } },
          ),
      ],
      [
        'a Task in another team',
        () => agentConversations().updateOne({ sessionId: TASK }, { $set: { teamId: 'team-2' } }),
      ],
      [
        'another call’s permission',
        () =>
          voicePreferenceCollection().updateOne(
            { _id: OWNER },
            { $set: { 'bergaDrive.callId': 'call-2' } },
          ),
      ],
      [
        'events not allowed',
        () =>
          voicePreferenceCollection().updateOne(
            { _id: OWNER },
            { $set: { 'bergaDrive.actions': ['task'] } },
          ),
      ],
    ]

    for (const [what, change] of changes) {
      await change()
      const asked = createEventByVoice(ctx, event, deps)

      await Bun.sleep(20)
      expect((await call().waiting()).count, what).toBe(0)
      expect((await asked).isError, what).toBe(true)
      // Put back for the next one.
      await bergaRequests().updateOne({ _id: REQUEST }, {
        $set: {
          voice: true,
          voiceCallId: CALL,
          status: 'running',
          'steps.0.status': 'running',
          userId: OWNER,
        },
      } as never)
      await agentConversations().updateOne({ sessionId: TASK }, {
        $set: { voiceBorn: true, parentSessionId: BOT, teamId: TEAM },
      } as never)
      await voicePreferenceCollection().updateOne(
        { _id: OWNER },
        { $set: { 'bergaDrive.callId': CALL, 'bergaDrive.actions': ['event'] } },
      )
    }
    expect(made).toEqual([])
  })

  test('taken back, or the step ending, between the yes being used and the event: nothing is created', async () => {
    const changes: [string, () => Promise<unknown>][] = [
      [
        'taken back',
        () => voicePreferenceCollection().updateOne({ _id: OWNER }, { $unset: { bergaDrive: '' } }),
      ],
      [
        'the step over',
        () => bergaRequests().updateOne({ _id: REQUEST }, { $set: { 'steps.0.status': 'failed' } }),
      ],
    ]

    for (const [what, change] of changes) {
      await seed()
      let used = 0
      const asked = createEventByVoice(ctx, event, {
        ...deps,
        waits: {
          ...deps.waits,
          use: async (...args) => {
            const done = await deps.waits.use(...args)

            used++
            await change()

            return done
          },
        },
      })

      expect(await yes(), what).toBe(true)
      expect((await asked).isError, what).toBe(true)
      expect([what, used]).toEqual([what, 1])
      expect((await requestOf()).steps[0]?.voiceEvent, what).toBeUndefined()
    }
    expect(made).toEqual([])
  })

  test('a step sets out to create one event, however many servers hold a yes for it', async () => {
    const step = (await eventByVoiceDeps.step(OWNER, TASK))!
    const claims = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => eventByVoiceDeps.claim(step, `voice-event:${String(n)}`)),
    )

    expect(claims.filter(Boolean)).toHaveLength(1)
    expect((await eventByVoiceDeps.step(OWNER, TASK))?.used).toBe(true)
  })
})
