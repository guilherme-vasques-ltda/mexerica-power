// The request that waits for a call's yes, as it is kept: asked, answered and used once each,
// whichever server does it, and only while the permission of that call holds. The same rules run
// on the test double the other tests use and, when TEST_MONGODB_URI is set, on a real MongoDB.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'

import { voicePreferenceCollection } from '../speech-voices'
import { memoryBergaDrive } from '../test-doubles'

import { memoryDelegateStore } from './berga-delegate-doubles'
import { mongoDelegateStore } from './berga-delegate-store'
import { askDelegateByVoice, DELEGATES_PER_CALL, withDelegateCard } from './berga-delegate-voice'
import { BERGA_DRIVE_VERSION, mongoBergaDriveStore } from './berga-drive'

import type { DelegateStore, DelegateWait } from './berga-delegate-store'
import type { BergaDrive, BergaDriveStore } from './berga-drive'
import type { ChatBridge } from './chat'

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const START = new Date('2026-12-18T12:00:00Z')
const at = (seconds: number) => new Date(START.getTime() + seconds * 1000)
const CALL = { id: 'call-1', teamId: TEAM }
const MAX = DELEGATES_PER_CALL
const drive = (change: Partial<BergaDrive> = {}): BergaDrive => ({
  version: BERGA_DRIVE_VERSION,
  teamId: TEAM,
  bots: ['bot-1'],
  actions: ['task'],
  grantedAt: START,
  expiresAt: at(1800),
  callId: CALL.id,
  ...change,
})
const wait = (waitId: string, change: Partial<DelegateWait> = {}): DelegateWait => ({
  waitId,
  sessionId: 'berga-chat',
  botId: 'bot-1',
  prompt: 'resuma as contas',
  title: 'ask Financeiro: resuma as contas',
  until: at(45),
  ...change,
})

type Made = { permission: BergaDriveStore; server: () => DelegateStore }

function rules(name: string, skip: boolean, make: () => Made, hooks: () => void) {
  describe.skipIf(skip)(`a request waiting for a call’s yes, kept ${name}`, () => {
    hooks()
    let permission: BergaDriveStore
    /** Two servers: the one the Berga's turn runs on, and the one the call is on. */
    let turn: DelegateStore
    let call: DelegateStore

    beforeEach(async () => {
      const made = make()

      permission = made.permission
      turn = made.server()
      call = made.server()
      await permission.end(OWNER)
      await permission.give(OWNER, drive())
    })

    test('asked on one server, it is seen, answered once and used once from the other', async () => {
      expect(await turn.ask(OWNER, CALL, wait('w1'), MAX, at(0))).toBe(true)
      expect(await call.read(OWNER, CALL.id, at(1))).toMatchObject({
        waitId: 'w1',
        sessionId: 'berga-chat',
        botId: 'bot-1',
        title: 'ask Financeiro: resuma as contas',
      })
      // Not answered yet: there is no yes to use.
      expect(await turn.use(OWNER, CALL, wait('w1'), MAX, at(1))).toBe(false)
      expect(await call.answer(OWNER, CALL.id, 'w1', true, at(2))).toBe(true)
      // A second answer, from either server, changes nothing.
      expect(await call.answer(OWNER, CALL.id, 'w1', false, at(2))).toBe(false)
      expect(await turn.answer(OWNER, CALL.id, 'w1', false, at(2))).toBe(false)
      expect((await turn.read(OWNER, CALL.id, at(3)))?.answer).toBe(true)
      // Used at the same moment from several servers: once.
      const used = await Promise.all(
        [turn, call, turn, call, turn].map((server) =>
          server.use(OWNER, CALL, wait('w1'), MAX, at(3)),
        ),
      )

      expect(used.filter(Boolean)).toHaveLength(1)
      expect(await call.read(OWNER, CALL.id, at(3))).toBeNull()
      expect((await permission.read(OWNER))?.confirmed).toBe(1)
    })

    test('one waits at a time, whichever server asks; a no, or its time, frees the place', async () => {
      const asked = await Promise.all(
        [turn, call, turn, call].map((server, n) =>
          server.ask(OWNER, CALL, wait(`w${String(n)}`), MAX, at(0)),
        ),
      )

      expect(asked.filter(Boolean)).toHaveLength(1)
      const kept = (await call.read(OWNER, CALL.id, at(1)))!

      expect(await call.answer(OWNER, CALL.id, kept.waitId, false, at(1))).toBe(true)
      expect(await turn.use(OWNER, CALL, kept, MAX, at(1))).toBe(false)
      await turn.drop(OWNER, kept.waitId)
      expect(await turn.ask(OWNER, CALL, wait('late'), MAX, at(2))).toBe(true)
      // Its time is up: not read, not answered, and the next one may be asked.
      expect(await call.read(OWNER, CALL.id, at(46))).toBeNull()
      expect(await call.answer(OWNER, CALL.id, 'late', true, at(46))).toBe(false)
      expect(await turn.ask(OWNER, CALL, wait('next', { until: at(90) }), MAX, at(46))).toBe(true)
      // Dropping another request's place does nothing.
      await turn.drop(OWNER, 'late')
      expect((await call.read(OWNER, CALL.id, at(47)))?.waitId).toBe('next')
    })

    test('a call confirms a few at most, counted across servers', async () => {
      for (let n = 0; n < MAX; n++) {
        const server = n % 2 ? turn : call
        const id = `w${String(n)}`

        expect(await server.ask(OWNER, CALL, wait(id), MAX, at(n))).toBe(true)
        expect(await call.answer(OWNER, CALL.id, id, true, at(n))).toBe(true)
        expect(await turn.use(OWNER, CALL, wait(id), MAX, at(n))).toBe(true)
      }
      expect(await turn.ask(OWNER, CALL, wait('one-more'), MAX, at(9))).toBe(false)
      expect(await call.ask(OWNER, CALL, wait('one-more'), MAX, at(9))).toBe(false)
      // Given again, it is another permission: it counts from nothing, for the call that takes it.
      await permission.give(OWNER, drive())
      expect(await turn.ask(OWNER, CALL, wait('again'), MAX, at(9))).toBe(true)
    })

    test('without the permission of that call, in that team, for that Bot, nothing is asked', async () => {
      for (const change of [
        { callId: undefined },
        { callId: 'call-2' },
        { teamId: 'team-2' },
        { bots: ['bot-2'] },
        { expiresAt: at(0) },
        { version: BERGA_DRIVE_VERSION + 1 },
      ] as Partial<BergaDrive>[]) {
        await permission.give(OWNER, drive(change))
        expect(await turn.ask(OWNER, CALL, wait('w1'), MAX, at(0)), JSON.stringify(change)).toBe(
          false,
        )
        expect(await call.read(OWNER, CALL.id, at(1))).toBeNull()
      }
      await permission.end(OWNER)
      expect(await turn.ask(OWNER, CALL, wait('w1'), MAX, at(0))).toBe(false)
    })

    test('a yes is not used once the permission ended, lapsed, was given again or left that Bot out', async () => {
      const changes: [string, () => Promise<unknown>, Date][] = [
        ['the call ended', () => permission.end(OWNER, CALL.id), at(3)],
        ['taken back in the app', () => permission.end(OWNER), at(3)],
        [
          'given again, for the next call',
          () => permission.give(OWNER, drive({ callId: undefined })),
          at(3),
        ],
        [
          'given again without that Bot',
          () => permission.give(OWNER, drive({ bots: ['bot-2'] })),
          at(3),
        ],
        ['lapsed', () => Promise.resolve(), at(1801)],
      ]

      for (const [what, change, when] of changes) {
        await permission.give(OWNER, drive())
        expect(await turn.ask(OWNER, CALL, wait('w1', { until: at(3600) }), MAX, at(0))).toBe(true)
        expect(await call.answer(OWNER, CALL.id, 'w1', true, at(1))).toBe(true)
        await change()
        expect(await turn.use(OWNER, CALL, wait('w1'), MAX, when), what).toBe(false)
        expect((await permission.read(OWNER))?.confirmed, what).toBeUndefined()
      }
    })

    test('an event waits only where events were allowed, and a yes is used only in its time', async () => {
      const event = {
        requestId: 'request-1',
        step: 0,
        accountId: 'account-1',
        calendarId: 'cal-own',
        read: { title: 'Dentista', start: '2026-12-21', end: '2026-12-22', calendar: 'Pessoal' },
      }

      // Tasks allowed, events not: a forwarding may wait, an event may not.
      expect(await turn.ask(OWNER, CALL, wait('e1', { event }), MAX, at(0))).toBe(false)
      await permission.give(OWNER, drive({ actions: ['event'] }))
      expect(await turn.ask(OWNER, CALL, wait('e1', { event }), MAX, at(0))).toBe(true)
      expect((await call.read(OWNER, CALL.id, at(1)))?.event).toEqual(event)
      expect(await call.answer(OWNER, CALL.id, 'e1', true, at(1))).toBe(true)
      // Events are no longer allowed by the time the yes is used.
      await permission.give(OWNER, drive({ actions: ['task'] }))
      expect(await turn.use(OWNER, CALL, wait('e1', { event }), MAX, at(2))).toBe(false)
      // A yes kept in time and used after its time is not used.
      await permission.give(OWNER, drive({ actions: ['event'] }))
      expect(await turn.ask(OWNER, CALL, wait('e2', { event }), MAX, at(0))).toBe(true)
      expect(await call.answer(OWNER, CALL.id, 'e2', true, at(44))).toBe(true)
      expect(await turn.use(OWNER, CALL, wait('e2', { event }), MAX, at(46))).toBe(false)
      expect((await permission.read(OWNER))?.confirmed).toBeUndefined()
    })

    test('another call never reads or answers it', async () => {
      expect(await turn.ask(OWNER, CALL, wait('w1'), MAX, at(0))).toBe(true)
      expect(await call.read(OWNER, 'call-2', at(1))).toBeNull()
      expect(await call.answer(OWNER, 'call-2', 'w1', true, at(1))).toBe(false)
      expect(await turn.use(OWNER, { ...CALL, id: 'call-2' }, wait('w1'), MAX, at(1))).toBe(false)
      expect((await call.read(OWNER, CALL.id, at(1)))?.answer).toBeUndefined()
    })

    test('the whole way: the Berga’s turn on one server, the call that says yes on another', async () => {
      const switches = { ...config.mexericaVoice }
      const base = {
        waiting: () => Promise.resolve({ count: 0, ids: [], card: null }),
        find: () => Promise.resolve(null),
        allowOnce: () => Promise.resolve(false),
        denyOnce: () => Promise.resolve(false),
      } as unknown as ChatBridge
      const now = () => new Date(START.getTime() + 1000)
      const onCallServer = withDelegateCard(
        base,
        { id: CALL.id, userId: OWNER, sessionId: 'berga-chat' },
        { waits: call, now },
      )

      Object.assign(config.mexericaVoice, {
        berga: true,
        bergaActs: true,
        bergaActsFor: [`${TEAM}:${OWNER}`],
      })
      try {
        const asked = askDelegateByVoice(
          { userId: OWNER, sessionId: 'berga-chat' },
          { steps: [{ botId: 'bot-1', prompt: 'resuma as contas' }] },
          {
            store: permission,
            waits: turn,
            now,
            botName: () => Promise.resolve('Financeiro'),
            teamOf: () => Promise.resolve(TEAM),
            waitMs: 5_000,
            lookMs: 5,
          },
        )
        let card = (await onCallServer.waiting()).card

        for (let tries = 0; !card && tries < 100; tries++) {
          await Bun.sleep(5)
          card = (await onCallServer.waiting()).card
        }
        expect(card).toMatchObject({ title: 'ask Financeiro: resuma as contas', server: true })
        expect(await onCallServer.allowOnce(card!.waitId)).toBe(true)
        expect(await asked).toEqual({ botId: 'bot-1', prompt: 'resuma as contas', callId: CALL.id })
        expect((await onCallServer.waiting()).count).toBe(0)
      } finally {
        Object.assign(config.mexericaVoice, switches)
      }
    })
  })
}

const kept = new Map<string, BergaDrive>()

rules(
  'in a test’s own map',
  false,
  () => ({ permission: memoryBergaDrive(kept), server: () => memoryDelegateStore(kept) }),
  () => undefined,
)
rules(
  'in the database',
  !process.env.TEST_MONGODB_URI,
  () => ({
    permission: mongoBergaDriveStore(() => Promise.resolve(false)),
    server: mongoDelegateStore,
  }),
  () => {
    beforeAll(connectDb)
    afterAll(async () => {
      await voicePreferenceCollection().deleteMany({ _id: OWNER })
      await closeDb()
    })
  },
)
