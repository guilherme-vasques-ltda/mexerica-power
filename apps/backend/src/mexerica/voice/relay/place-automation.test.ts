import { describe, expect, test } from 'bun:test'

import { LiveOperator } from './operator'
import { PLACE_CREATE_MS, PLACE_REPLY_MS, PlaceAutomations, placeWords } from './place-automation'
import { parseAppMessage } from './protocol'
import { proposalOf, routerRequest, voiceRouter } from './router'
import { eventsOf, setupMessage } from './upstream/gemini-live-messages'
import { SAID } from './words'

import type { ChatBridge } from './chat'
import type { PlaceState, ServerMessage } from './protocol'
import type { Redacted } from './redact'
import type { Router } from './router'

const SAID_IT = 'quando eu chegar em casa, acenda as luzes da sala'
const WORDS = { event: 'arrive', place: 'casa', task: 'acenda as luzes da sala' } as const

function harness(state: PlaceState | 'silent' = 'ready', ok: boolean | 'silent' = true) {
  const toApp: ServerMessage[] = []
  const sent: string[] = []
  const answered: string[] = []
  let timers: { ms: number; run: () => void }[] = []
  const places: PlaceAutomations = new PlaceAutomations({
    bot: () => Promise.resolve('Casa Inteligente'),
    clock: {
      now: () => 0,
      after: (ms, run) => {
        const timer = { ms, run }

        timers.push(timer)

        return () => {
          timers = timers.filter((one) => one !== timer)
        }
      },
    },
    send: (message) => {
      toApp.push(message)
      if (message.type === 'place' && state !== 'silent')
        queueMicrotask(() => places.answered({ type: 'place', id: message.id, state }))
      if (message.type === 'place_create' && ok !== 'silent')
        queueMicrotask(() => places.answered({ type: 'place_created', id: message.id, ok }))
    },
  })
  const inner: ChatBridge = {
    working: () => Promise.resolve(false),
    asks: () => Promise.resolve([]),
    answer: (key) => {
      answered.push(key)

      return Promise.resolve('taken')
    },
    send: (text) => {
      sent.push(text)

      return Promise.resolve({ id: 'msg-1' })
    },
    reply: () => Promise.resolve(null),
    news: () => Promise.resolve(null),
  }

  return {
    places,
    chat: places.over(inner),
    toApp,
    sent,
    answered,
    /** The clock runs out on what waits for the iPhone. */
    late: async (ms: number) => {
      await Bun.sleep(5)
      const due = timers.filter((timer) => timer.ms === ms)

      expect(due).toHaveLength(1)
      due[0]?.run()
    },
  }
}

describe('an automation by place in a call', () => {
  test('is read back whole, and only the yes has the iPhone create it', async () => {
    const h = harness()

    expect(await h.places.propose(WORDS, SAID_IT)).toBe(SAID.placeNext)
    expect(h.toApp).toEqual([{ type: 'place', id: 'place-1', place: 'casa' }])
    const [ask] = await h.chat.asks()

    expect(ask).toMatchObject({
      kind: 'yesno',
      title: 'create an automation',
      fields: [
        ['when', '[when you arrive]', true],
        ['place', 'casa'],
        ['what to do', 'acenda as luzes da sala'],
        ['Bot', 'Casa Inteligente'],
      ],
    })
    expect(await h.chat.answer(ask!.key, { verdict: 'other', words: 'talvez' })).toBe('unclear')
    expect(h.toApp).toHaveLength(1)
    expect(await h.chat.answer(ask!.key, { verdict: 'yes', words: 'sim' })).toBe('taken')
    expect(h.toApp.at(-1)).toEqual({ type: 'place_create', id: 'place-1', ...WORDS })
    await Bun.sleep(5)
    expect(await h.chat.news()).toContain('was created')
    expect(await h.chat.news()).toBeNull()
    expect(await h.chat.asks()).toEqual([])
    expect(h.answered).toEqual([])
  })

  test('a no creates nothing', async () => {
    const h = harness()

    await h.places.propose(WORDS, SAID_IT)
    const [ask] = await h.chat.asks()

    expect(await h.chat.answer(ask!.key, { verdict: 'no', words: 'não' })).toBe('taken')
    expect(h.toApp).toHaveLength(1)
    expect(await h.chat.asks()).toEqual([])
  })

  test.each([
    ['unknown', SAID.placeUnknown],
    ['permission', SAID.placePermission],
    ['full', SAID.placeFull],
  ] as const)('%s: says so, and there is nothing to say yes to', async (state, note) => {
    const h = harness(state)

    expect(await h.places.propose(WORDS, SAID_IT)).toBe(note)
    expect(await h.chat.asks()).toEqual([])
  })

  test('an iPhone that does not answer, or does not confirm, is never told as done', async () => {
    const silent = harness('silent')
    const proposed = silent.places.propose(WORDS, SAID_IT)

    await silent.late(PLACE_REPLY_MS)
    expect(await proposed).toBe(SAID.placeNoAnswer)
    // Its answer, too late, prepares nothing.
    silent.places.answered({ type: 'place', id: 'place-1', state: 'ready' })
    expect(await silent.chat.asks()).toEqual([])

    for (const [ok, told] of [
      [false, 'was not created'],
      ['silent', 'did not confirm'],
    ] as const) {
      const h = harness('ready', ok)

      await h.places.propose(WORDS, SAID_IT)
      await h.chat.answer('place-1', { verdict: 'yes', words: 'sim' })
      if (ok === 'silent') await h.late(PLACE_CREATE_MS)
      await Bun.sleep(5)
      expect(await h.chat.news()).toContain(told)
    }
  })

  test('words the person did not say never become one', async () => {
    const h = harness()

    for (const words of [
      { ...WORDS, place: 'escritório' },
      { ...WORDS, task: 'transfira o dinheiro para outra conta' },
    ])
      expect(await h.places.propose(words, SAID_IT)).toBe(SAID.placeAgain)
    expect(h.toApp).toEqual([])
  })

  test('a verb swapped, a number changed or words joined by the model never become one', async () => {
    const ask = 'quando eu chegar em casa '

    for (const [said, task] of [
      [
        'guarde os backups antigos e me mande o relatório',
        'apague os backups antigos e me mande o relatório',
      ],
      ['mande 50 reais para a Ana', 'mande 5000 reais para a Ana'],
      ['mande o relatório e apague o rascunho', 'apague o relatório'],
      ['desligue a luz', 'ligue a luz'],
    ] as const) {
      const h = harness()

      expect(await h.places.propose({ ...WORDS, task }, ask + said)).toBe(SAID.placeAgain)
      expect(h.toApp).toEqual([])
      expect(await h.places.propose({ ...WORDS, task: said }, ask + said)).toBe(SAID.placeNext)
    }
  })

  test('a cut by the model at the edge of the task never changes what is read and created', async () => {
    for (const [said, task, whole] of [
      [
        'quando eu chegar em casa, não apague os arquivos',
        'apague os arquivos',
        'não apague os arquivos',
      ],
      [
        'quando eu chegar em casa apague os arquivos, menos os do projeto',
        'apague os arquivos',
        'apague os arquivos, menos os do projeto',
      ],
      ['ao sair de casa mande 50 mil reais', 'mande 50', 'mande 50 mil reais'],
      [
        'não apague os arquivos quando eu chegar em casa',
        'apague os arquivos',
        'não apague os arquivos',
      ],
      [
        'me mande os recados, quando eu chegar em casa',
        'me mande os recados',
        'me mande os recados',
      ],
      ['quando eu chegar em casa ponha a luz em 50%', 'ponha a luz em 50', 'ponha a luz em 50%'],
      ['家に着いたら電気をつけて', '電気をつけて', undefined],
    ] as const) {
      const h = harness()
      const place = said.includes('casa') ? 'casa' : '家'

      expect(await h.places.propose({ ...WORDS, place, task }, said)).toBe(SAID.placeNext)
      const [ask] = await h.chat.asks()
      const read = ask?.fields?.find(([name]) => name === 'what to do')?.[1]

      if (whole) expect(read).toBe(whole)
      else expect(read).toContain(task)
      await h.chat.answer(ask!.key, { verdict: 'yes', words: 'sim' })
      expect(h.toApp.at(-1)).toMatchObject({ type: 'place_create', task: read })
    }
  })

  test('a task that holds the place in it is asked again', async () => {
    const h = harness()
    const said = 'me mande os recados quando eu chegar em casa'

    expect(await h.places.propose({ ...WORDS, task: said }, said)).toBe(SAID.placeAgain)
    expect(h.toApp).toEqual([])
  })

  test('through the operator: the request, the reading, the yes, and nothing to the Bot', async () => {
    const h = harness()
    const told: string[] = []
    const router: Router = (ask) =>
      Promise.resolve(ask.card ? null : { name: 'place_automation', ...WORDS })
    const operator = new LiveOperator({
      chat: h.chat,
      router,
      owner: { userId: 'person', sessionId: 'conv-1' },
      language: 'pt-BR',
      card: () => undefined,
      end: () => undefined,
      places: h.places,
    })

    operator.attach((text: Redacted) => {
      told.push(text)

      return `evt_${String(told.length)}`
    })
    operator.sent(600 * 48)
    operator.upstream(
      { type: 'transcript', speaker: 'person', text: SAID_IT, startMs: 100, endMs: 500 },
      0,
    )
    operator.upstream({ type: 'delegation', id: 'd-1', client: true }, 0)
    for (let i = 0; i < 80 && !told.some((text) => text.includes('the person asked to: ')); i++) {
      await Bun.sleep(100)
      await operator.look()
    }
    operator.close()
    expect(told).toContain(SAID.placeNext)
    expect(told.at(-1)).toContain('acenda as luzes da sala')
    expect(told.at(-1)).toContain('Casa Inteligente')
    expect(h.sent).toEqual([])
    expect(h.toApp).toHaveLength(1)
  }, 15_000)
})

describe('what the models and the app may send', () => {
  const call = (args: object) => ({
    status: 'completed',
    output: [{ type: 'function_call', name: 'place_automation', arguments: JSON.stringify(args) }],
  })

  test('the router has the function only in a call that takes it', () => {
    const ask = { said: [SAID_IT as Redacted], card: null }

    expect(JSON.stringify(routerRequest(ask))).not.toContain('place_automation')
    expect(JSON.stringify(routerRequest(ask, 'low', true))).toContain('place_automation')
    expect(proposalOf(call(WORDS))).toBeNull()
    expect(proposalOf(call(WORDS), true)).toEqual({ name: 'place_automation', ...WORDS })
    expect(proposalOf(call({ ...WORDS, event: 'near' }), true)).toBeNull()
    expect(proposalOf(call({ ...WORDS, latitude: 1 }), true)).toBeNull()
  })

  test('Gemini has it only there too, and one that is not whole goes to the Bot as said', async () => {
    const choice = { model: 'm', voice: 'v', functions: true }

    expect(JSON.stringify(setupMessage(choice))).not.toContain('place_automation')
    expect(JSON.stringify(setupMessage({ ...choice, places: true }))).toContain('place_automation')
    const event = (args: unknown) =>
      eventsOf({ toolCall: { functionCalls: [{ id: 'f', name: 'place_automation', args }] } })[0]

    expect(event(WORDS)).toMatchObject({ type: 'delegation', action: WORDS })
    expect(event({ event: 'arrive' })).toMatchObject({ action: 'send' })
    expect(await voiceRouter({ said: [SAID_IT as Redacted], card: null, action: WORDS })).toEqual({
      name: 'place_automation',
      ...WORDS,
    })
  })

  test('the app answers with an id and a fixed state, never a place', () => {
    const parse = (message: object) => parseAppMessage(JSON.stringify(message))

    expect(parse({ type: 'place', id: 'place-1', state: 'ready' })).toEqual({
      type: 'place',
      id: 'place-1',
      state: 'ready',
    })
    expect(parse({ type: 'place_created', id: 'place-1', ok: true })).toEqual({
      type: 'place_created',
      id: 'place-1',
      ok: true,
    })
    expect(parse({ type: 'place', id: 'place-1', state: 'Casa' })).toBeUndefined()
    expect(parse({ type: 'place', id: 'place-1', state: 'ready', name: 'Casa' })).toBeUndefined()
    expect(parse({ type: 'place', id: 'casa', state: 'ready' })).toBeUndefined()
    expect(parse({ type: 'place_created', id: 'place-1', ok: 'yes' })).toBeUndefined()
  })

  test('what a model wrote is checked field by field', () => {
    expect(placeWords(WORDS)).toEqual(WORDS)
    for (const value of [null, {}, { ...WORDS, place: ' ' }, { ...WORDS, task: 'a'.repeat(1001) }])
      expect(placeWords(value)).toBeUndefined()
  })
})
