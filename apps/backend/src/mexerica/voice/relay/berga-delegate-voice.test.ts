import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { memoryBergaDrive } from '../test-doubles'

import { sensitive } from './approval-policy'
import { memoryDelegateStore } from './berga-delegate-doubles'
import {
  DELEGATES_PER_CALL,
  DELEGATE_PROMPT_MAX,
  askDelegateByVoice,
  confirmedCall,
  delegateByVoice,
  oneShortStep,
  voiceConfirmed,
  voiceRequestLive,
  withDelegateCard,
} from './berga-delegate-voice'

import type { BergaDrive } from './berga-drive'
import type { DelegateDeps } from './berga-delegate-voice'
import type { ChatBridge, Waiting } from './chat'

const START = new Date('2026-12-18T12:00:00Z')
const PERSON = 'person-1'
const CHAT = 'berga-chat'
const ctx = { userId: PERSON, sessionId: CHAT }
const ask = { steps: [{ botId: 'bot-1', title: 'anything', prompt: 'resuma as contas a pagar' }] }
const given = (over: Partial<BergaDrive> = {}): BergaDrive => ({
  version: 1,
  teamId: 'team-1',
  bots: ['bot-1'],
  actions: ['task'],
  grantedAt: START,
  expiresAt: new Date(START.getTime() + 30 * 60_000),
  callId: 'call-1',
  ...over,
})
const was = { ...config.mexericaVoice }
const on = { berga: true, bergaActs: true, bergaActsFor: ['team-1:person-1'] }
let calls = 0

beforeEach(() => {
  Object.assign(config.mexericaVoice, on)
  calls++
})
afterEach(() => {
  Object.assign(config.mexericaVoice, was)
})

function setup(drive: BergaDrive | null = given(), names: Record<string, string> = {}) {
  const store = memoryBergaDrive()
  // The test's clock: where it was set, plus the real time since, so a wait runs out by itself.
  let set = START.getTime() - Date.now()

  if (drive) store.kept.set(PERSON, drive)
  const deps: DelegateDeps = {
    store,
    waits: memoryDelegateStore(store.kept),
    lookMs: 2,
    now: () => new Date(Date.now() + set),
    botName: ({ botId }) =>
      Promise.resolve({ 'bot-1': 'Financeiro', 'bot-2': 'Agenda', ...names }[botId] ?? null),
    teamOf: () => Promise.resolve('team-1'),
    waitMs: 80,
  }
  const waits: Waiting = { count: 0, ids: [], card: null }
  const base = {
    waiting: () => Promise.resolve(waits),
    find: () => Promise.resolve(null),
    allowOnce: () => Promise.resolve(false),
    denyOnce: () => Promise.resolve(false),
  } as unknown as ChatBridge
  const bridge = (callId = 'call-1') =>
    withDelegateCard(base, { id: callId, userId: PERSON, sessionId: CHAT }, deps)
  /** The call sees the request as its one card and answers it, as the operator does after a yes. */
  const answer = async (yes: boolean, callId = 'call-1') => {
    await Bun.sleep(5)
    const { card } = await bridge(callId).waiting()

    if (!card) return false

    return yes ? bridge(callId).allowOnce(card.waitId) : bridge(callId).denyOnce(card.waitId)
  }

  return {
    store,
    deps,
    waits,
    bridge,
    answer,
    at: (minutes: number) => {
      set = START.getTime() + minutes * 60_000 - Date.now()
    },
  }
}

describe('one step, short enough to be said whole', () => {
  test('one step to one Bot, with only its Bot and its request kept', () => {
    expect(oneShortStep(ask)).toEqual({ botId: 'bot-1', prompt: 'resuma as contas a pagar' })
    expect(
      oneShortStep({ steps: [{ botId: 'b', prompt: '  one   two ', dependsOn: [] }] }),
    ).toEqual({ botId: 'b', prompt: 'one two' })
  })

  test('anything else is no request for a call', () => {
    const step = ask.steps[0]

    for (const args of [
      null,
      {},
      { steps: [] },
      { steps: [step, step] },
      { steps: [{ ...step, dependsOn: [0] }] },
      { steps: [{ ...step, botId: '' }] },
      { steps: [{ ...step, prompt: '   ' }] },
      { steps: [{ ...step, prompt: 7 }] },
      { steps: [{ ...step, prompt: 'first line\nsecond line' }] },
      { steps: [{ ...step, prompt: 'x'.repeat(DELEGATE_PROMPT_MAX + 1) }] },
      { steps: ['bot-1'] },
    ])
      expect(oneShortStep(args), JSON.stringify(args)).toBeNull()
    expect(
      oneShortStep({ steps: [{ ...step, prompt: 'x'.repeat(DELEGATE_PROMPT_MAX) }] }),
    ).not.toBeNull()
  })
})

describe('a request the Berga forwards in a call', () => {
  test('the person’s yes, through the call that took the permission, forwards that step once', async () => {
    const { deps, answer, bridge } = setup()
    const asked = askDelegateByVoice(ctx, ask, deps)

    await Bun.sleep(5)
    const { count, card } = await bridge().waiting()

    // What the call reads was made here: the Bot's own name and the whole request.
    expect(count).toBe(1)
    expect(card).toMatchObject({
      tool: 'berga_delegate',
      title: 'ask Financeiro: resuma as contas a pagar',
      input: { botId: 'bot-1', prompt: 'resuma as contas a pagar' },
      server: true,
    })
    expect(await bridge().find(card?.toolCallId ?? '')).toEqual({
      waitId: card?.waitId ?? '',
      userId: PERSON,
      sessionId: CHAT,
    })
    expect(await answer(true)).toBe(true)
    // With the call that heard the yes, which goes with the request from here on.
    expect(await asked).toEqual({
      botId: 'bot-1',
      prompt: 'resuma as contas a pagar',
      callId: 'call-1',
    })
    // Answered once: nothing waits, and the same answer again reaches nothing.
    expect((await bridge().waiting()).count).toBe(0)
    expect(await bridge().allowOnce(card?.waitId ?? '')).toBe(false)
  })

  test('a no, silence, or the call ending refuses it', async () => {
    const { deps, answer, store } = setup()
    const refused = askDelegateByVoice(ctx, ask, deps)

    expect(await answer(false)).toBe(true)
    expect(await refused).toBeNull()
    expect(await askDelegateByVoice(ctx, ask, deps)).toBeNull()
    const waiting = askDelegateByVoice(ctx, ask, { ...deps, waitMs: 5_000 })

    await Bun.sleep(5)
    // The call ends, and what it took ends with it (berga-drive-call.ts).
    await store.end(PERSON, 'call-1')
    expect(await waiting).toBeNull()
    // Silence: its time runs out.
    store.kept.set(PERSON, given())
    expect(await askDelegateByVoice(ctx, ask, deps)).toBeNull()
    expect(store.kept.get(PERSON)?.waiting).toBeUndefined()
  })

  test('without the permission of a call, in this team, for this Bot, nothing is even asked', async () => {
    for (const [drive, args] of [
      [null, ask],
      [given({ callId: undefined }), ask],
      [given({ teamId: 'team-2' }), ask],
      [given({ bots: ['bot-2'] }), ask],
      [given({ bots: [] }), ask],
      [given({ expiresAt: START }), ask],
      [given({ version: 2 }), ask],
      [given(), { steps: [ask.steps[0], ask.steps[0]] }],
      [given({ bots: ['bot-9'] }), { steps: [{ botId: 'bot-9', prompt: 'x' }] }],
    ] as const) {
      const { deps, bridge } = setup(drive)
      const asked = askDelegateByVoice(ctx, args, deps)

      await Bun.sleep(5)
      expect((await bridge().waiting()).count).toBe(0)
      expect(await asked).toBeNull()
    }
  })

  test('with the server switch off, nothing is asked whatever was allowed', async () => {
    for (const off of [{ bergaActs: false }, { berga: false }]) {
      Object.assign(
        config.mexericaVoice,
        { berga: true, bergaActs: true, bergaActsFor: ['team-1:person-1'] },
        off,
      )
      const { deps, bridge } = setup()
      const asked = askDelegateByVoice(ctx, ask, deps)

      await Bun.sleep(5)
      expect((await bridge().waiting()).count).toBe(0)
      expect(await asked).toBeNull()
    }
  })

  test('a Bot whose name cannot be said whole, or a sentence too long, is not asked', async () => {
    for (const name of ['', '   ', 'N'.repeat(31)]) {
      const { deps } = setup(given(), { 'bot-1': name })

      expect(await askDelegateByVoice(ctx, ask, deps)).toBeNull()
    }
  })

  test('only the call that took the permission sees it; another call of the same chat sees nothing', async () => {
    const { deps, bridge, answer } = setup()
    const asked = askDelegateByVoice(ctx, ask, deps)

    await Bun.sleep(5)
    expect((await bridge('call-2').waiting()).count).toBe(0)
    expect(await answer(true, 'call-2')).toBe(false)
    expect(await answer(true)).toBe(true)
    expect(await asked).not.toBeNull()
  })

  test('another card waiting with it leaves both to the app', async () => {
    const { deps, bridge, waits } = setup()

    Object.assign(waits, { count: 1, ids: ['agent-wait'], card: null })
    const asked = askDelegateByVoice(ctx, ask, deps)

    await Bun.sleep(5)
    const seen = await bridge().waiting()

    expect(seen.count).toBe(2)
    expect(seen.card).toBeNull()
    expect(seen.ids).toContain('agent-wait')
    expect(await asked).toBeNull()
  })

  test('one waits at a time: a second request while one waits is refused', async () => {
    const { deps, answer } = setup()
    const first = askDelegateByVoice(ctx, ask, deps)

    await Bun.sleep(5)
    expect(await askDelegateByVoice(ctx, ask, deps)).toBeNull()
    await answer(true)
    expect(await first).not.toBeNull()
  })

  test(`a call confirms ${String(DELEGATES_PER_CALL)} at most`, async () => {
    const { deps, answer } = setup()

    for (let n = 0; n < DELEGATES_PER_CALL; n++) {
      const asked = askDelegateByVoice(ctx, ask, deps)

      await answer(true)
      expect(await asked).not.toBeNull()
    }
    expect(await askDelegateByVoice(ctx, ask, deps)).toBeNull()
  })

  test('taken back, lapsed, or given again for another call between the yes and the forwarding: not forwarded', async () => {
    for (const change of ['taken back', 'lapsed', 'another call', 'bot removed'] as const) {
      const { deps, store, answer, at } = setup()
      const asked = askDelegateByVoice(ctx, ask, deps)

      await Bun.sleep(5)
      if (change === 'taken back') await store.end(PERSON)
      else if (change === 'lapsed') at(30)
      else if (change === 'another call') store.kept.set(PERSON, given({ callId: 'call-2' }))
      else store.kept.set(PERSON, given({ bots: ['bot-2'] }))
      // The call still shows it until it is answered; the answer no longer forwards anything.
      await answer(true)
      expect(await asked, change).toBeNull()
    }
  })

  test('the tool runs once with what was confirmed, inside the mark its own check reads, and tells only that it was forwarded', async () => {
    const { deps, answer, store } = setup()
    const ran: { args: unknown; marked: boolean; other: boolean; call?: string }[] = []
    const handler = (args: unknown) => {
      ran.push({
        args,
        marked: voiceConfirmed('berga_delegate'),
        other: voiceConfirmed('berga_stop'),
        // The call that heard the yes goes with it, whatever the permission says by then.
        call: (store.kept.set(PERSON, given({ callId: 'call-2' })), confirmedCall()),
      })

      return Promise.resolve(toolResult({ id: 'request-1', title: 'SECRET title' }))
    }
    const model = {
      steps: [{ ...ask.steps[0], title: 'SECRET title', model: 'big', effort: 'max' }],
    }
    const result = delegateByVoice(ctx, model, handler, deps)

    await answer(true)
    expect((await result).structuredContent).toMatchObject({ forwarded: true })
    expect(JSON.stringify(await result)).not.toContain('SECRET')
    expect(ran).toEqual([
      {
        args: {
          steps: [
            {
              botId: 'bot-1',
              title: 'resuma as contas a pagar',
              prompt: 'resuma as contas a pagar',
            },
          ],
        },
        marked: true,
        other: false,
        call: 'call-1',
      },
    ])
    // Outside that one call of the tool, there is no mark.
    expect(voiceConfirmed('berga_delegate')).toBe(false)
    // Refused: the tool does not run. A tool that fails after the yes says only that.
    const refused = delegateByVoice(ctx, ask, handler, deps)

    await answer(false)
    expect((await refused).isError).toBe(true)
    expect(ran).toHaveLength(1)
    const failing = delegateByVoice(
      ctx,
      ask,
      () => Promise.resolve(toolError('SECRET reason')),
      deps,
    )

    await answer(true)
    expect((await failing).isError).toBe(true)
    expect(JSON.stringify(await failing)).not.toContain('SECRET')
  })
})

describe('a request made on a call and the permission of that call', () => {
  test('its steps may start only while that call’s permission holds for their Bot', async () => {
    const { deps, store, at } = setup()
    const request = { userId: PERSON, teamId: 'team-1', voiceCallId: 'call-1' }

    expect(await voiceRequestLive(request, 'bot-1', deps)).toBe(true)
    expect(await voiceRequestLive(request, 'bot-2', deps)).toBe(false)
    expect(await voiceRequestLive({ ...request, voiceCallId: 'call-2' }, 'bot-1', deps)).toBe(false)
    expect(await voiceRequestLive({ ...request, voiceCallId: undefined }, 'bot-1', deps)).toBe(
      false,
    )
    at(30)
    expect(await voiceRequestLive(request, 'bot-1', deps)).toBe(false)
    at(0)
    // No longer on for this person in this team, or for anyone, while the call is still open: the
    // permission is as it was, and no step starts.
    for (const off of [
      { bergaActsFor: [] },
      { bergaActsFor: ['team-1:person-2', 'team-2:person-1'] },
      { bergaActs: false },
      { berga: false },
    ]) {
      Object.assign(config.mexericaVoice, off)
      expect(await voiceRequestLive(request, 'bot-1', deps)).toBe(false)
      Object.assign(config.mexericaVoice, on)
      expect(await voiceRequestLive(request, 'bot-1', deps)).toBe(true)
    }
    // With no list, as it ships, the switch alone decides.
    Object.assign(config.mexericaVoice, { bergaActsFor: undefined })
    expect(await voiceRequestLive(request, 'bot-1', deps)).toBe(true)
    // The call ended: its permission ended with it.
    await store.end(PERSON, 'call-1')
    expect(await voiceRequestLive(request, 'bot-1', deps)).toBe(false)
  })

  test('taken off the list in the middle of the call: nothing more is asked or forwarded, even with a yes', async () => {
    for (const off of [{ bergaActsFor: [] }, { bergaActsFor: ['team-1:person-2'] }]) {
      Object.assign(config.mexericaVoice, on)
      const { deps, answer, bridge, store } = setup()
      // The call is open and already forwarded one, as allowed.
      const first = askDelegateByVoice(ctx, ask, deps)

      expect(await answer(true)).toBe(true)
      expect(await first).toMatchObject({ callId: 'call-1' })
      // Off while a request waits for the yes: the yes is heard, and nothing is forwarded.
      const waiting = askDelegateByVoice(ctx, ask, deps)

      await Bun.sleep(5)
      expect((await bridge().waiting()).count).toBe(1)
      Object.assign(config.mexericaVoice, off)
      await answer(true)
      expect(await waiting).toBeNull()
      // And from then on nothing is even asked, while the permission itself is still kept.
      let ran = 0
      const result = await delegateByVoice(
        ctx,
        ask,
        () => {
          ran++

          return Promise.resolve({ content: [] })
        },
        deps,
      )

      expect(result.isError).toBe(true)
      expect(ran).toBe(0)
      expect((await bridge().waiting()).count).toBe(0)
      expect(store.kept.get(PERSON)?.callId).toBe('call-1')
    }
  })
})

describe('what voice may confirm of it', () => {
  const card = {
    tool: 'berga_delegate',
    title: 'ask Financeiro: resuma as contas a pagar',
    input: { botId: 'bot-1', prompt: 'resuma as contas a pagar' },
  }

  test('the request the server made is read; the same from an agent, without the mark, is for the app', () => {
    expect(sensitive({ ...card, server: true } as never)).toBe(false)
    expect(sensitive(card)).toBe(true)
    expect(sensitive({ ...card, tool: 'berga_stop', server: true } as never)).toBe(true)
    expect(sensitive({ ...card, tool: 'Bash', server: true } as never)).toBe(true)
  })

  test('a request with a sensitive word, a path or a group in it stays in the app', () => {
    for (const prompt of [
      'apague o token do banco',
      'delete os eventos de amanhã',
      'leia ~/.ssh/id_rsa',
      'rode {a,b}',
      'mande a senha, password 123',
    ])
      expect(
        sensitive({
          ...card,
          title: `ask Financeiro: ${prompt}`,
          input: { botId: 'bot-1', prompt },
          server: true,
        } as never),
        prompt,
      ).toBe(true)
  })
})
