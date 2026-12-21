import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import * as agentCalendar from '@/mexerica/google-calendar/agent-auth'

import { memoryBergaDrive } from '../test-doubles'

import { memoryDelegateStore } from './berga-delegate-doubles'
import { askDelegateByVoice, withDelegateCard } from './berga-delegate-voice'
import { createEventByVoice, ownCalendar } from './event-by-voice'
import { CONFIRMS_PER_CALL } from './voice-confirm'

import type { BergaDrive } from './berga-drive'
import type { ChatBridge } from './chat'
import type { EventDeps } from './event-by-voice'

const START = new Date('2026-12-18T12:00:00Z')
const PERSON = 'person-1'
const TASK = 'task-of-the-step'
const BERGA = 'berga-chat'
const ctx = { userId: PERSON, sessionId: TASK }
const event = {
  accountId: 'voice',
  calendarId: 'voice',
  title: 'Dentista',
  start: '2026-12-21T09:00:00-03:00',
  end: '2026-12-21T10:00:00-03:00',
  timeZone: 'America/Sao_Paulo',
}
const READ = 'add "Dentista" on 2026-12-21 09:00-10:00 America/Sao_Paulo time to calendar Pessoal'
const given = (over: Partial<BergaDrive> = {}): BergaDrive => ({
  version: 1,
  teamId: 'team-1',
  bots: ['bot-1'],
  actions: ['event'],
  grantedAt: START,
  expiresAt: new Date(START.getTime() + 30 * 60_000),
  callId: 'call-1',
  ...over,
})
const was = { ...config.mexericaVoice }

beforeEach(() => {
  Object.assign(config.mexericaVoice, {
    berga: true,
    bergaActs: true,
    bergaActsFor: ['team-1:person-1'],
  })
})
afterEach(() => {
  Object.assign(config.mexericaVoice, was)
})

function setup(drive: BergaDrive | null = given()) {
  const store = memoryBergaDrive()
  const set = START.getTime() - Date.now()
  const now = () => new Date(Date.now() + set)
  const waits = memoryDelegateStore(store.kept)
  const made: unknown[] = []
  const state = {
    step: {
      requestId: 'request-1',
      index: 0,
      botId: 'bot-1',
      teamId: 'team-1',
      callId: 'call-1',
      originSessionId: BERGA,
      used: false,
    } as Awaited<ReturnType<EventDeps['step']>>,
    member: 3 as number | null,
    calendar: { accountId: 'account-1', calendarId: 'cal-own', name: 'Pessoal' } as Awaited<
      ReturnType<EventDeps['calendar']>
    >,
    onlyReads: false,
    fail: undefined as Error | undefined,
    claims: [] as string[],
  }

  if (drive) store.kept.set(PERSON, drive)
  const deps: EventDeps = {
    store,
    waits,
    now,
    waitMs: 80,
    lookMs: 2,
    onlyReads: () => Promise.resolve(state.onlyReads),
    step: (userId, taskId) =>
      Promise.resolve(userId === PERSON && taskId === TASK ? state.step : null),
    member: () => Promise.resolve(state.member),
    calendar: () => Promise.resolve(state.calendar),
    claim: (_step, waitId) => {
      if (state.claims.length > 0) return Promise.resolve(false)
      state.claims.push(waitId)

      return Promise.resolve(true)
    },
    create: (owner, target, what, botId) => {
      made.push({ owner, target, what, botId })

      return state.fail ? Promise.reject(state.fail) : Promise.resolve({})
    },
  }
  const base = {
    waiting: () => Promise.resolve({ count: 0, ids: [], card: null }),
    find: () => Promise.resolve(null),
    allowOnce: () => Promise.resolve(false),
    denyOnce: () => Promise.resolve(false),
  } as unknown as ChatBridge
  const call = (callId = 'call-1', sessionId = BERGA) =>
    withDelegateCard(base, { id: callId, userId: PERSON, sessionId }, { waits, now })
  /** The call sees it as its one card and answers it, as the operator does after a yes. */
  const answer = async (yes: boolean, before?: () => unknown) => {
    await Bun.sleep(8)
    const { card } = await call().waiting()

    if (!card) return null
    await before?.()
    await (yes ? call().allowOnce(card.waitId) : call().denyOnce(card.waitId))

    return card
  }

  return { store, deps, state, made, call, answer, waits, now }
}

const text = (result: { content: unknown }) => JSON.stringify(result.content)

describe('one simple event, confirmed aloud, in a step forwarded in a call', () => {
  test('the opt-in read-only path cannot look up a destination, ask or create by voice', async () => {
    const mode = spyOn(agentCalendar, 'agentCalendarEnabled').mockReturnValue(true)
    const { deps, made, state, call } = setup()
    const calendar = spyOn(deps, 'calendar')

    try {
      expect((await createEventByVoice(ctx, event, deps)).isError).toBe(true)
      expect((await call().waiting()).count).toBe(0)
      expect(calendar).not.toHaveBeenCalled()
      expect(state.claims).toEqual([])
      expect(made).toEqual([])
    } finally {
      mode.mockRestore()
    }
  })

  test('the person’s yes creates what they heard, once, on the calendar the server found', async () => {
    const { deps, answer, made, state, store, call } = setup()
    const asked = createEventByVoice(ctx, event, deps)
    const card = await answer(true)

    expect(card).toMatchObject({
      tool: 'calendar_create_event',
      title: READ,
      server: true,
      input: { title: 'Dentista', calendar: 'Pessoal', timeZone: 'America/Sao_Paulo' },
    })
    // What is read holds no id of the account, the calendar, the request or the Bot.
    expect(JSON.stringify(card)).not.toMatch(/account-1|cal-own|request-1|bot-1/u)
    const result = await asked

    expect(result.isError).toBeFalsy()
    expect(result.structuredContent).toMatchObject({ created: true })
    expect(text(result)).toContain('not checked')
    expect(made).toEqual([
      {
        owner: { teamId: 'team-1', userId: PERSON, membership: 3 },
        target: { accountId: 'account-1', calendarId: 'cal-own', name: 'Pessoal' },
        what: {
          title: 'Dentista',
          start: event.start,
          end: event.end,
          timeZone: event.timeZone,
          allDay: false,
        },
        botId: 'bot-1',
      },
    ])
    expect(state.claims).toHaveLength(1)
    expect(store.kept.get(PERSON)).toMatchObject({ confirmed: 1 })
    expect(store.kept.get(PERSON)?.waiting).toBeUndefined()
    expect((await call().waiting()).count).toBe(0)
  })

  test('a sentence that does not fit whole with its zone is for the app', async () => {
    const { deps, call, made } = setup()
    const long = {
      ...event,
      title: 'T'.repeat(60),
      start: '2026-12-21T09:00:00-03:00',
      end: '2026-12-21T10:00:00-03:00',
      timeZone: 'America/Argentina/Buenos_Aires',
    }
    const asked = createEventByVoice(ctx, long, deps)

    await Bun.sleep(8)
    expect((await call().waiting()).count).toBe(0)
    expect((await asked).isError).toBe(true)
    expect(made).toEqual([])
  })

  test('a no, silence, another call or another conversation: nothing is created', async () => {
    const { deps, answer, made, call, state } = setup()
    const refused = createEventByVoice(ctx, event, deps)

    await Bun.sleep(8)
    // Only the call that took the permission, with the Berga's own conversation, sees it.
    expect((await call('call-2').waiting()).count).toBe(0)
    expect((await call('call-1', 'another-chat').waiting()).count).toBe(0)
    expect(await answer(false)).not.toBeNull()
    expect((await refused).isError).toBe(true)
    expect((await createEventByVoice(ctx, event, deps)).isError).toBe(true)
    expect(made).toEqual([])
    expect(state.claims).toEqual([])
  })

  test('each thing that has to hold, missing, refuses before anything is asked', async () => {
    type State = ReturnType<typeof setup>['state']
    const none = { accountId: 'account-1', calendarId: 'cal-own' }
    /** What is changed before asking: the switches, what the server finds, or the permission kept. */
    const cases: {
      what: string
      switches?: object
      state?: Partial<State>
      drive?: BergaDrive | null
    }[] = [
      { what: 'the server switch off', switches: { bergaActs: false } },
      { what: 'the Berga switch off', switches: { berga: false } },
      { what: 'a turn that read outside data', state: { onlyReads: true } },
      { what: 'no step of a request confirmed aloud', state: { step: null } },
      { what: 'the person no longer in the team', state: { member: null } },
      { what: 'no calendar of their own, or more than one', state: { calendar: null } },
      {
        what: 'a calendar whose name cannot be said whole',
        state: { calendar: { ...none, name: 'N'.repeat(31) } },
      },
      { what: 'a calendar with no name', state: { calendar: { ...none, name: '  ' } } },
      { what: 'no permission', drive: null },
      { what: 'a permission no call took', drive: given({ callId: undefined }) },
      { what: 'another call’s permission', drive: given({ callId: 'call-2' }) },
      { what: 'another team', drive: given({ teamId: 'team-2' }) },
      { what: 'another Bot', drive: given({ bots: ['bot-2'] }) },
      { what: 'tasks allowed, events not', drive: given({ actions: ['task'] }) },
      { what: 'lapsed', drive: given({ expiresAt: START }) },
    ]

    for (const { what, switches, state, drive } of [
      ...cases,
      {
        what: 'a step that already set out to create one',
        used: true,
      } as (typeof cases)[number] & {
        used?: boolean
      },
    ]) {
      Object.assign(
        config.mexericaVoice,
        { berga: true, bergaActs: true, bergaActsFor: ['team-1:person-1'] },
        switches,
      )
      const made = setup(drive === undefined ? given() : drive)

      Object.assign(made.state, state)
      if (what.startsWith('a step that already') && made.state.step) made.state.step.used = true
      const asked = createEventByVoice(ctx, event, made.deps)

      await Bun.sleep(8)
      expect((await made.call().waiting()).count, what).toBe(0)
      expect((await asked).isError, what).toBe(true)
      expect(made.made, what).toEqual([])
    }
    const { deps, call, made } = setup()
    const more = createEventByVoice(ctx, { ...event, description: 'levar exames' }, deps)

    await Bun.sleep(8)
    expect((await call().waiting()).count).toBe(0)
    expect((await more).isError).toBe(true)
    expect(made).toEqual([])
  })

  test('taken back, lapsed, events no longer allowed, the step over or the calendar another by the yes: not created', async () => {
    type Made = ReturnType<typeof setup>
    const kept = ({ store }: Made) => store.kept.get(PERSON)
    const changes: [string, (made: Made) => unknown][] = [
      ['taken back in the app', ({ store }) => store.end(PERSON)],
      ['the call ended', ({ store }) => store.end(PERSON, 'call-1')],
      [
        'given again for the next call',
        ({ store }) => store.kept.set(PERSON, given({ callId: undefined })),
      ],
      [
        'events no longer allowed',
        (made) => Object.assign(kept(made) ?? {}, { actions: ['task'] }),
      ],
      ['the Bot left out', (made) => Object.assign(kept(made) ?? {}, { bots: ['bot-2'] })],
      // In the middle of the call: the permission is still kept, and it no longer serves.
      ['taken off the list', () => Object.assign(config.mexericaVoice, { bergaActsFor: [] })],
      [
        'on for someone else only',
        () => Object.assign(config.mexericaVoice, { bergaActsFor: ['team-1:person-2'] }),
      ],
      ['the server switch off', () => Object.assign(config.mexericaVoice, { bergaActs: false })],
      ['the step over', ({ state }) => Object.assign(state, { step: null })],
      ['the person out of the team', ({ state }) => Object.assign(state, { member: null })],
      [
        'another calendar',
        ({ state }) =>
          Object.assign(state, { calendar: { ...state.calendar, calendarId: 'cal-2' } }),
      ],
      [
        'another account',
        ({ state }) => Object.assign(state, { calendar: { ...state.calendar, accountId: 'a-2' } }),
      ],
      [
        'two calendars of their own by now',
        ({ state }) => Object.assign(state, { calendar: null }),
      ],
    ]

    for (const [what, change] of changes) {
      Object.assign(config.mexericaVoice, {
        berga: true,
        bergaActs: true,
        bergaActsFor: ['team-1:person-1'],
      })
      const made = setup()
      const asked = createEventByVoice(ctx, event, made.deps)

      // Right after the yes is kept, before it is used.
      const card = await made.answer(true)

      expect(card, what).not.toBeNull()
      await change(made)
      expect((await asked).isError, what).toBe(true)
      expect(made.made, what).toEqual([])
    }
  })

  test('what is created is what was read: sending it again, changed, after the yes changes nothing', async () => {
    const { deps, answer, made, state } = setup()
    const asked = createEventByVoice(ctx, event, deps)

    await answer(true, async () => {
      // While the first waits, the same step asks for another: one waits at a time.
      const other = await createEventByVoice(ctx, { ...event, title: 'Outra coisa' }, deps)

      expect(other.isError).toBe(true)
    })
    expect((await asked).isError).toBeFalsy()
    expect(made).toHaveLength(1)
    expect(made[0]).toMatchObject({ what: { title: 'Dentista' } })
    // The step set out to create its one event: it gets no other, whatever the person would say.
    state.step!.used = true
    const again = createEventByVoice(ctx, event, deps)

    await Bun.sleep(8)
    expect((await again).isError).toBe(true)
    expect(made).toHaveLength(1)
  })

  test('the same step confirmed twice at once creates one', async () => {
    const { deps, made, state, store, waits, now } = setup()

    // Two servers hold a yes for the same step: only one may set out to create.
    state.claims.push('claimed-elsewhere')
    const asked = createEventByVoice(ctx, event, deps)

    await Bun.sleep(8)
    const waiting = store.kept.get(PERSON)!.waiting!

    await waits.answer(PERSON, 'call-1', waiting.waitId, true, now())
    expect((await asked).isError).toBe(true)
    expect(made).toEqual([])
  })

  test('when it cannot be told whether it was created, it says so, and the step gets no other', async () => {
    const { deps, answer, made, state } = setup()

    state.fail = new Error('socket hang up')
    const asked = createEventByVoice(ctx, event, deps)

    await answer(true)
    const result = await asked

    expect(result.isError).toBe(true)
    expect(text(result)).toContain('cannot be told')
    expect(text(result)).not.toContain('socket')
    expect(made).toHaveLength(1)
    expect(state.claims).toHaveLength(1)
  })

  test(`a call confirms ${String(CONFIRMS_PER_CALL)} in all, forwardings and events together`, async () => {
    const { deps, answer, store, state, made } = setup()
    const forward = {
      store,
      waits: deps.waits,
      now: deps.now,
      waitMs: 80,
      lookMs: 2,
      botName: () => Promise.resolve('Financeiro'),
      teamOf: () => Promise.resolve('team-1'),
    }
    const said = { steps: [{ botId: 'bot-1', prompt: 'resuma as contas' }] }

    for (let n = 0; n < CONFIRMS_PER_CALL - 1; n++) {
      const asked = askDelegateByVoice({ userId: PERSON, sessionId: BERGA }, said, forward)

      await answer(true)
      expect(await asked).not.toBeNull()
    }
    const last = createEventByVoice(ctx, event, deps)

    await answer(true)
    expect((await last).isError).toBeFalsy()
    expect(store.kept.get(PERSON)?.confirmed).toBe(CONFIRMS_PER_CALL)
    // Neither kind is asked again in that call.
    state.claims.length = 0
    expect((await createEventByVoice(ctx, event, deps)).isError).toBe(true)
    expect(await askDelegateByVoice({ userId: PERSON, sessionId: BERGA }, said, forward)).toBeNull()
    expect(made).toHaveLength(1)
  })
})

describe('the one calendar of the person’s own', () => {
  const owner = { teamId: 'team-1', userId: PERSON, membership: 3 }
  const cal = (id: string, accessRole: 'owner' | 'writer' | 'reader', hidden = false) => ({
    id,
    name: id,
    accessRole,
    hidden,
  })
  const accounts =
    (...lists: (ReturnType<typeof cal>[] | Error)[]) =>
    () =>
      Promise.resolve(
        lists.map((list, at) => ({
          id: `account-${String(at)}`,
          calendars: () => (list instanceof Error ? Promise.reject(list) : Promise.resolve(list)),
        })),
      )

  test('exactly one they own, that the Bot may write to and that is not hidden', async () => {
    expect(
      await ownCalendar(owner, 'bot-1', accounts([cal('own', 'owner'), cal('team', 'writer')])),
    ).toEqual({ accountId: 'account-0', calendarId: 'own', name: 'own' })
    expect(
      await ownCalendar(owner, 'bot-1', accounts([cal('read', 'reader')], [cal('own', 'owner')])),
    ).toEqual({ accountId: 'account-1', calendarId: 'own', name: 'own' })
  })

  test('one they may only write to is not theirs; none, many, hidden or a doubt is for the app', async () => {
    expect(await ownCalendar(owner, 'bot-1', accounts([cal('team', 'writer')]))).toBeNull()
    expect(await ownCalendar(owner, 'bot-1', accounts())).toBeNull()
    expect(await ownCalendar(owner, 'bot-1', accounts([]))).toBeNull()
    expect(await ownCalendar(owner, 'bot-1', accounts([cal('own', 'owner', true)]))).toBeNull()
    expect(
      await ownCalendar(owner, 'bot-1', accounts([cal('a', 'owner'), cal('b', 'owner')])),
    ).toBeNull()
    expect(
      await ownCalendar(owner, 'bot-1', accounts([cal('a', 'owner')], [cal('b', 'owner')])),
    ).toBeNull()
    // An account that cannot be read now may hold another of their own.
    await expect(
      ownCalendar(owner, 'bot-1', accounts([cal('a', 'owner')], new Error('unavailable'))),
    ).rejects.toThrow()
  })
})
