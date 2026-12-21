import { describe, expect, test } from 'bun:test'

import { cardSignature } from './approval-policy'
import { guarded } from './chat'
import { WORKING_FIRST_MS, WORKING_REPEAT_MS } from './ending'
import { LiveOperator, MAX_REFUSALS } from './operator'
import { ECHO_MARGIN_MS } from './turns'
import { APP_ONLY_WHAT, SAID, UPDATE_PREFIX } from './words'

import type { CardFacts, ChatBridge } from './chat'
import type { Proposal, Router, RouterAsk } from './router'
import type { Clock } from './turns'

const READ: CardFacts = {
  waitId: 'wait-1',
  toolCallId: 'call-1',
  approvalId: 'openab:wait-1',
  tool: 'Read',
  title: 'read',
  input: { file_path: 'src/app.ts' },
}

function manualClock() {
  let now = 1_000
  let timers: { at: number; run: () => void; id: number }[] = []
  let ids = 0
  const clock: Clock = {
    now: () => now,
    after: (ms, run) => {
      const id = ++ids

      timers.push({ at: now + ms, run, id })

      return () => {
        timers = timers.filter((timer) => timer.id !== id)
      }
    },
  }
  const advance = async (ms: number) => {
    const until = now + ms

    for (;;) {
      const next = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0]

      if (!next) break
      timers = timers.filter((timer) => timer !== next)
      now = next.at
      next.run()
      await Bun.sleep(0)
    }
    now = until
    await Bun.sleep(0)
  }

  return { clock, advance }
}

function harness(
  options: {
    language?: string
    cards?: CardFacts[]
    proposal?: Proposal | null
    wordTimes?: false
    router?: Router
  } = {},
) {
  const { clock, advance } = manualClock()
  const state = {
    cards: options.cards ?? [READ],
    working: false,
    known: true,
    /** What the Bot answered to each message, by the message's id. */
    replies: {} as Record<string, string>,
    /** A Bot already busy takes the message into its running turn: no turn of its own. */
    busy: false,
    /** A busy Bot whose queue is followed: the message waits, and its run is known when over. */
    queued: false,
    access: true,
    proposal: options.proposal === undefined ? null : options.proposal,
    winner: undefined as string | undefined,
  }
  const allowed: string[] = []
  const denied: string[] = []
  const sent: string[] = []
  const replyReads: string[] = []
  const turns: ((runId: string | null) => void)[] = []
  const asks: RouterAsk[] = []
  const told: { text: string; how: string; delegation: string | null; id: string }[] = []
  const appCards: { id: string; canAllowByVoice: boolean }[] = []
  const ended: string[] = []
  const inner: ChatBridge = {
    working: () => Promise.resolve(state.working),
    waiting: () =>
      Promise.resolve({
        count: state.cards.length,
        ids: state.cards.map((card) => card.waitId),
        card: state.known && state.cards.length === 1 ? (state.cards[0] ?? null) : null,
      }),
    find: (toolCallId) => {
      const card = state.cards.find((item) => item.toolCallId === toolCallId)

      return Promise.resolve(
        card ? { waitId: card.waitId, userId: 'person', sessionId: 'conv-1' } : null,
      )
    },
    allowOnce: (waitId) => {
      if (state.winner) return Promise.resolve(false)
      state.winner = waitId
      allowed.push(waitId)

      return Promise.resolve(true)
    },
    denyOnce: (waitId) => {
      if (state.winner) return Promise.resolve(false)
      state.winner = waitId
      denied.push(waitId)

      return Promise.resolve(true)
    },
    send: (text) => {
      sent.push(text)
      const id = `msg-${sent.length}`

      const done = new Promise<string | null>((resolve) => turns.push(resolve))

      if (state.queued) return Promise.resolve({ id, done, queued: true as const })

      return Promise.resolve(state.busy ? { id } : { id, done })
    },
    reply: (runId) => {
      replyReads.push(runId)

      return Promise.resolve(state.replies[runId] ?? null)
    },
  }
  const chat = guarded(
    inner,
    () => Promise.resolve(state.access),
    () => ended.push('consent'),
  )
  const operator = new LiveOperator({
    chat,
    router: (ask) => {
      asks.push(ask)

      return options.router ? options.router(ask) : Promise.resolve(state.proposal)
    },
    owner: { userId: 'person', sessionId: 'conv-1' },
    language: options.language ?? 'pt-BR',
    card: (card) => appCards.push(card),
    end: (reason) => ended.push(reason),
    ...(options.wordTimes === false ? { wordTimes: false as const } : {}),
    clock,
  })
  let seq = 0
  let mic = 0

  operator.attach((text, how, delegation) => {
    const id = `evt_${told.length + 1}`

    told.push({ text, how, delegation, id })

    return id
  })
  /** Microphone audio reaching the server now, as the provider will place it. */
  const speak = (ms: number) => {
    operator.sent(ms * 48)
    mic += ms

    return { startMs: mic - ms + 100, endMs: mic - 100 }
  }
  /** The provider takes the last note and the operator says it; the app plays it to the end. */
  const announce = async (words = 'Cartão card 1: o Bot quer: read, em src/app.ts.') => {
    await advance(2_000)
    const note = told.at(-1)

    if (note) operator.upstream({ type: 'appended', clientEventId: note.id }, seq)
    seq++
    operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, seq)
    operator.upstream({ type: 'transcript', speaker: 'operator', text: words }, seq)
    await advance(900)
    operator.played(seq)
  }
  const say = async (text: string, proven = true) => {
    await advance(200)
    const at = speak(600)

    operator.upstream({ type: 'transcript', speaker: 'person', text, ...(proven ? at : {}) }, seq)
    await advance(2_100)
  }

  return {
    operator,
    state,
    allowed,
    denied,
    sent,
    replyReads,
    /** The turn the last message started is over, after the run with this reply id, or none. */
    turnOver: async (runId: string | null = 'run-1') => {
      turns.shift()?.(runId)
      await advance(0)
    },
    asks,
    told,
    appCards,
    ended,
    advance,
    announce,
    say,
    speak,
    seq: () => seq,
  }
}

const allow = (card = 'card-1'): Proposal => ({ name: 'answer_approval', card })

describe('voice approvals', () => {
  test('a plain yes after the announcement ended allows the announced wait once', async () => {
    const h = harness({ proposal: allow() })

    await h.announce()
    expect(h.appCards).toEqual([{ id: 'card-1', canAllowByVoice: true }])
    expect(h.told[0]?.text).toContain('Approval card card-1')
    await h.say('Sim, pode.')
    expect(h.allowed).toEqual([])
    await h.say('sim')
    expect(h.allowed).toEqual(['wait-1'])
    expect(h.told.at(-1)?.text).toBe('The card was allowed once.')
  })

  test.each([
    [
      'pt-BR',
      [
        'espera',
        'o que é isso?',
        'aprova o quê?',
        'sim, mas só esse arquivo',
        'acho que sim',
        'sim?',
      ],
    ],
    [
      'en',
      ['wait', 'what is that?', 'approve what?', 'yes, but only that file', 'i think so', 'yes?'],
    ],
    ['es', ['espera', '¿qué es eso?', 'sí, pero solo ese archivo', 'creo que sí']],
    ['fr', ['attends', "c'est quoi ?", 'oui, mais seulement ce fichier']],
    ['ja', ['待って', 'それは何？', 'たぶんはい']],
    ['ko', ['잠깐', '그게 뭐야?']],
    ['id', ['tunggu', 'apa itu?']],
    ['th', ['รอก่อน', 'นั่นคืออะไร?']],
    ['zh-CN', ['等一下', '那是什么？']],
    ['zh-TW', ['等一下', '那是什麼？']],
  ])(
    'in %s, waits, questions and conditions go to the app even when proposed',
    async (language, phrases) => {
      for (const phrase of phrases) {
        const h = harness({ language, proposal: allow() })

        await h.announce()
        await h.say(phrase)
        expect(h.allowed).toEqual([])
        expect(h.denied).toEqual([])
        expect(h.told.at(-1)?.text).toContain('in the app')
      }
    },
  )

  test.each([
    ['pt-BR', 'não'],
    ['en', 'no'],
    ['es', 'no'],
    ['fr', 'non'],
    ['ja', 'いいえ'],
    ['ko', '아니'],
    ['id', 'tidak'],
    ['th', 'ไม่'],
    ['zh-CN', '不'],
    ['zh-TW', '不'],
  ])("in %s, the person's own plain no refuses the announced wait once", async (language, no) => {
    const h = harness({ language, proposal: allow() })

    await h.announce()
    await h.say(no)
    expect(h.denied).toEqual(['wait-1'])
    expect(h.allowed).toEqual([])
    expect(h.told.at(-1)?.text).toBe('The card was refused.')
  })

  test('the card is read in one sentence by its title, redacted, and voice may answer a reading tool', async () => {
    const card = { ...READ, title: 'read_file' }
    const h = harness({ cards: [card], proposal: allow() })

    await h.announce('Cartão card 1: o Bot quer: Read File.')
    expect(h.appCards).toEqual([{ id: 'card-1', canAllowByVoice: true }])
    expect(h.told[0]?.text).toBe(
      `${UPDATE_PREFIX}Approval card card-1: the Bot wants to: read file.`,
    )
    await h.say('pode')
    expect(h.allowed).toEqual(['wait-1'])
  })

  test('a request the server made for the Berga to forward is read whole, and a plain yes confirms it once', async () => {
    const forward = {
      waitId: 'voice-delegate:1',
      toolCallId: 'voice-delegate:1',
      approvalId: 'voice:voice-delegate:1',
      tool: 'berga_delegate',
      title: 'ask Financeiro: resuma as contas a pagar',
      input: { botId: 'bot-1', prompt: 'resuma as contas a pagar' },
    }
    const said = 'Cartão card 1: o Bot quer: ask Financeiro: resuma as contas a pagar.'
    const h = harness({ cards: [{ ...forward, server: true } as CardFacts], proposal: allow() })

    await h.announce(said)
    expect(h.appCards).toEqual([{ id: 'card-1', canAllowByVoice: true }])
    expect(h.told[0]?.text).toBe(
      `${UPDATE_PREFIX}Approval card card-1: the Bot wants to: ask Financeiro: resuma as contas a pagar.`,
    )
    // More than a yes, or a yes before the sentence was heard whole, confirms nothing.
    await h.say('sim, e também apague tudo')
    expect(h.allowed).toEqual([])
    await h.say('sim')
    expect(h.allowed).toEqual(['voice-delegate:1'])
    // The same card as an agent would ask it, without the server's mark, is only for the app.
    const agent = harness({ cards: [forward], proposal: allow() })

    await agent.announce(said)
    expect(agent.appCards).toEqual([{ id: 'card-1', canAllowByVoice: false }])
    await agent.say('sim')
    expect(agent.allowed).toEqual([])
    // A voice that only described it, without saying the whole request, did not announce it.
    const vague = harness({ cards: [{ ...forward, server: true } as CardFacts], proposal: allow() })

    await vague.announce('Cartão card 1: o Bot quer encaminhar um pedido ao Financeiro.')
    await vague.say('sim')
    expect(vague.allowed).toEqual([])
    // Without word times (Gemini) it is never confirmed by voice.
    const untimed = harness({
      cards: [{ ...forward, server: true } as CardFacts],
      proposal: allow(),
      wordTimes: false,
    })

    await untimed.announce(said)
    expect(untimed.appCards).toEqual([{ id: 'card-1', canAllowByVoice: false }])
  })

  test('a harmless title over a tool that writes, runs or fetches is only for the app', async () => {
    for (const card of [
      { ...READ, tool: 'Write', input: { file_path: 'src/app.ts', content: 'x' } },
      { ...READ, tool: 'Bash', input: { command: 'cat src/app.ts' } },
      { ...READ, tool: 'WebFetch', input: { url: 'https://example.com/a' } },
      { ...READ, tool: 'mcp__files__delete', input: { path: 'src/app.ts' } },
    ]) {
      const h = harness({ cards: [card], proposal: allow() })

      await h.announce()
      expect(h.appCards).toEqual([{ id: 'card-1', canAllowByVoice: false }])
      expect(h.told[0]?.text).not.toContain('read')
      await h.say('sim')
      expect(h.allowed).toEqual([])
    }
  })

  test('a secret in the title never reaches the provider', async () => {
    const key = `ghp_${'a1B2c3D4e5F6g7H8i9J0'.repeat(2)}`
    const h = harness({ cards: [{ ...READ, title: `Fetch with ${key}` }], proposal: allow() })

    await h.announce()
    expect(h.told[0]?.text).not.toContain(key)
  })

  test('a card whose title changed after it was read is read again and not allowed', async () => {
    const h = harness({ proposal: allow() })

    await h.announce()
    h.state.cards = [{ ...READ, title: 'write' }]
    await h.say('sim')
    expect(h.allowed).toEqual([])
    expect(h.appCards.at(-1)).toEqual({ id: 'card-2', canAllowByVoice: true })
    expect(h.told.at(-1)?.text).toContain('Approval card card-2')
  })

  test("the Bot's or the operator's own words never answer the card", async () => {
    const h = harness({ proposal: allow() })

    await h.announce()
    h.operator.upstream({ type: 'transcript', speaker: 'operator', text: 'sim' }, h.seq())
    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    await h.advance(3_000)
    expect(h.allowed).toEqual([])
    expect(h.asks).toEqual([])
  })

  test('a function call out of turn, with no words of the person, answers nothing', async () => {
    const h = harness({ proposal: allow() })

    await h.announce()
    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    h.operator.upstream({ type: 'delegation', id: 'del-2', client: true }, h.seq())
    await h.advance(3_000)
    expect(h.allowed).toEqual([])
    expect(h.denied).toEqual([])
  })

  test('a sign-in revoked before the yes: nothing is allowed and the call ends', async () => {
    const h = harness({ proposal: allow() })

    await h.announce()
    h.state.access = false
    await h.say('sim')
    expect(h.allowed).toEqual([])
    expect(h.ended).toContain('consent')
  })

  test('a yes cut off, without an end time, allows nothing', async () => {
    const h = harness({ proposal: allow() })

    await h.announce()
    await h.say('sim', false)
    expect(h.allowed).toEqual([])
  })

  test('a yes said before the announcement ended allows nothing', async () => {
    const h = harness({ proposal: allow() })

    await h.advance(2_000)
    await h.say('sim')
    expect(h.allowed).toEqual([])
  })

  test('an announcement that never named the card does not let a yes allow it', async () => {
    const h = harness({ proposal: allow() })

    await h.announce('Um momento, por favor.')
    await h.say('sim')
    expect(h.allowed).toEqual([])
  })

  test('a word that only holds the card id or the tool name does not name the card', async () => {
    for (const words of ['Cartão card 10: pronto.', 'Already done, cardinal.']) {
      const h = harness({ proposal: allow() })

      await h.announce(words)
      await h.say('sim')
      expect(h.allowed).toEqual([])
    }
  })

  test('the card id with a generic description does not read the card; its whole title does', async () => {
    const generic = harness({ proposal: allow() })

    await generic.announce('Cartão card 1, o Bot quer ler um arquivo.')
    await generic.say('sim')
    expect(generic.allowed).toEqual([])

    const card = { ...READ, title: 'Ação: listar arquivos' }
    const part = harness({ cards: [card], proposal: allow() })

    await part.announce('Cartão card 1: o Bot quer listar.')
    await part.say('sim')
    expect(part.allowed).toEqual([])

    const whole = harness({ cards: [card], proposal: allow() })

    await whole.announce('O Bot quer: acao, LISTAR arquivos!')
    await whole.say('sim')
    expect(whole.allowed).toEqual(['wait-1'])
  })

  test('operator audio the app never got voids the announcement', async () => {
    const h = harness({ proposal: allow() })

    await h.advance(2_000)
    const note = h.told.at(-1)

    if (note) h.operator.upstream({ type: 'appended', clientEventId: note.id }, 0)
    h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, 1)
    h.operator.upstream({ type: 'transcript', speaker: 'operator', text: 'Cartão card 1.' }, 1)
    h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, 1)
    await h.advance(900)
    h.operator.played(1)
    await h.say('sim')
    expect(h.allowed).toEqual([])
  })

  test('the announcement names the card by its tool, from the server', async () => {
    const h = harness({ proposal: allow() })

    await h.announce('O Bot quer usar read em src/app.ts.')
    await h.say('sim')
    expect(h.allowed).toEqual(['wait-1'])
  })

  test('a yes that started while the announcement played, transcribed after it, allows nothing', async () => {
    const h = harness({ proposal: allow() })

    await h.advance(2_000)
    const note = h.told.at(-1)

    if (note) h.operator.upstream({ type: 'appended', clientEventId: note.id }, 0)
    h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, 1)
    h.operator.upstream({ type: 'transcript', speaker: 'operator', text: 'Cartão card 1.' }, 1)
    await h.advance(300)
    const early = h.speak(600)

    await h.advance(600)
    h.operator.played(1)
    await h.advance(900)
    h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'sim', ...early }, 1)
    await h.advance(2_100)
    expect(h.allowed).toEqual([])
  })

  test('a yes heard while the operator talks may be its own echo: nothing is allowed', async () => {
    const h = harness({ proposal: allow() })

    await h.announce()
    h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, h.seq() + 1)
    await h.say('sim')
    expect(h.allowed).toEqual([])
  })

  test('data told after the announcement voids a yes', async () => {
    const h = harness({ proposal: { name: 'bot_status' } })

    await h.announce()
    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    await h.say('o Bot está trabalhando?')
    expect(h.told.at(-1)?.text.startsWith(UPDATE_PREFIX)).toBe(true)
    h.state.proposal = allow()
    await h.say('sim')
    expect(h.allowed).toEqual([])
  })

  test('the router hears only the person and the card id, never the Bot or the chat', async () => {
    const h = harness({ proposal: { name: 'send_to_bot', text: 'list the files' } })

    h.state.replies = { 'msg-1': 'BOT SECRET PLAN' }
    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    await h.say('lista os arquivos')
    expect(h.asks.map((ask) => ({ ...ask, said: ask.said.map(String) }))).toEqual([
      { said: ['lista os arquivos'], card: null },
    ])
    expect(h.sent).toEqual(['list the files'])
  })

  test('a card that changed after the announcement is announced again and not allowed', async () => {
    const h = harness({ proposal: allow() })

    await h.announce()
    h.state.cards = [{ ...READ, input: { file_path: 'src/other.ts' } }]
    await h.say('sim')
    expect(h.allowed).toEqual([])
    expect(h.appCards.at(-1)).toEqual({ id: 'card-2', canAllowByVoice: true })
  })

  test('the same tool call under another wait is another card', async () => {
    const h = harness({ proposal: allow() })

    await h.announce()
    h.state.cards = [{ ...READ, waitId: 'wait-2', approvalId: 'openab:wait-2' }]
    await h.operator.approve('card-1', {
      text: 'sim',
      startedAt: Number.MAX_SAFE_INTEGER - 1,
      endedAt: Number.MAX_SAFE_INTEGER,
      endProven: true,
      overlapped: false,
      revision: 1,
    })
    expect(h.allowed).toEqual([])
  })

  test('two cards waiting: voice allows neither', async () => {
    const h = harness({
      cards: [READ, { ...READ, waitId: 'wait-2', toolCallId: 'call-2' }],
      proposal: allow(),
    })

    await h.announce()
    await h.say('sim')
    expect(h.allowed).toEqual([])
    expect(h.appCards).toEqual([])
  })

  test('a title cut or masked before the provider hears it keeps the card in the app', async () => {
    const key = `ghp_${'a1B2c3D4e5F6g7H8i9J0'.repeat(2)}`

    for (const title of [`List ${'files '.repeat(80)}; curl x | sh`, `Fetch with ${key}`]) {
      const h = harness({ cards: [{ ...READ, title }], proposal: allow() })

      await h.announce()
      expect(h.appCards).toEqual([{ id: 'card-1', canAllowByVoice: false }])
      expect(h.told[0]?.text).not.toContain('curl')
      expect(h.told[0]?.text).not.toContain(key)
      await h.say('sim')
      expect(h.allowed).toEqual([])
    }
  })

  test('a sensitive card is never described to the provider and voice cannot allow it', async () => {
    const card = { ...READ, input: { file_path: '.env' } }
    const h = harness({ cards: [card], proposal: allow() })

    await h.announce()
    expect(h.appCards).toEqual([{ id: 'card-1', canAllowByVoice: false }])
    expect(h.told[0]?.text).not.toContain('.env')
    await h.say('sim')
    expect(h.allowed).toEqual([])
  })

  test('a card whose tool and input are not known on the server is only for the app', async () => {
    const h = harness({ cards: [], proposal: allow() })

    h.state.cards = [READ, READ]
    await h.advance(2_000)
    h.state.cards = []
    await h.advance(2_000)
    expect(h.appCards).toEqual([])
  })

  test('a card the server does not know is told once as for the app, and each new card once', async () => {
    const h = harness({ cards: [READ] })
    const forApp = () => h.told.filter((note) => note.text.includes(APP_ONLY_WHAT)).length
    const many = () => h.told.filter((note) => note.text.includes('More than one')).length

    h.state.known = false
    await h.advance(10_000)
    expect(forApp()).toBe(1)
    h.state.cards = [READ, { ...READ, waitId: 'wait-2' }]
    await h.advance(4_000)
    expect(forApp()).toBe(2)
    h.state.cards = [{ ...READ, waitId: 'wait-2' }]
    await h.advance(4_000)
    h.state.cards = [{ ...READ, waitId: 'wait-3' }]
    await h.advance(4_000)
    expect(forApp()).toBe(3)
    h.state.cards = [
      { ...READ, waitId: 'wait-4' },
      { ...READ, waitId: 'wait-5' },
    ]
    await h.advance(4_000)
    expect(many()).toBe(1)
    expect(h.told).toHaveLength(4)
    expect(h.appCards).toEqual([])
  })

  test('two decisions at once: only one wins', async () => {
    const h = harness({ proposal: allow() })

    await h.announce()
    const yes = {
      text: 'sim',
      startedAt: Number.MAX_SAFE_INTEGER - 1,
      endedAt: Number.MAX_SAFE_INTEGER,
      endProven: true,
      overlapped: false,
      revision: 1,
    }
    const results = await Promise.all([
      h.operator.approve('card-1', yes),
      h.operator.approve('card-1', yes),
    ])

    expect(h.allowed).toEqual(['wait-1'])
    expect(results.filter((result) => result === 'allowed')).toHaveLength(1)
  })

  test(`${MAX_REFUSALS} refused proposals in a row end the call`, async () => {
    const h = harness({ proposal: allow() })

    await h.announce()
    for (let i = 0; i < MAX_REFUSALS; i++) await h.say('espera')
    expect(h.ended).toEqual(['protocol'])
  })
})

describe('the operator and the Bot', () => {
  /** The person asks and the router proposes `text`. */
  const proposed = async (text = 'run the tests', access = true) => {
    const h = harness({ cards: [], proposal: { name: 'send_to_bot', text } })

    h.state.access = access
    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    await h.say('roda os testes')

    return h
  }

  test('a proposed request goes to the Bot once, with the text of the proposal', async () => {
    const h = await proposed()

    expect(h.sent).toEqual(['run the tests'])
    expect(h.asks).toHaveLength(1)
    expect(h.told[0]).toMatchObject({ how: 'thinking', delegation: 'del-1' })
    expect(h.told.at(-1)).toMatchObject({ how: 'commentary', delegation: 'del-1' })
    expect(h.told.at(-1)?.text).toContain('now with the Bot')
    await h.say('sim')
    await h.advance(2_000)
    expect(h.sent).toEqual(['run the tests'])
  })

  test('a request whose end the server cannot place never goes to the Bot', async () => {
    const h = harness({ cards: [], proposal: { name: 'send_to_bot', text: 'run the tests' } })

    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    await h.say('roda os testes', false)
    expect(h.sent).toEqual([])
    expect(h.told.at(-1)?.text).toContain('did not go to the Bot')
  })

  test('a request said over the operator, maybe its echo, never goes to the Bot', async () => {
    const h = harness({ cards: [], proposal: { name: 'send_to_bot', text: 'run the tests' } })

    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, h.seq() + 1)
    await h.say('roda os testes')
    expect(h.sent).toEqual([])
    expect(h.told.at(-1)?.text).toContain('did not go to the Bot')
  })

  test('without access, nothing goes to the Bot and the call ends', async () => {
    const h = await proposed('run the tests', false)

    expect(h.sent).toEqual([])
    expect(h.ended).toContain('consent')
    expect(JSON.stringify(h.told)).not.toContain('now with the Bot')
  })

  test('the voice model gets only the answer of the run this call started, by its run id, as data', async () => {
    const h = await proposed()

    h.state.replies = {
      'run-1': 'All 12 tests pass. Key [redacted]',
      'msg-1': 'ANOTHER TURN BY POSITION',
      'run-0': 'ANOTHER TURN',
    }
    const before = h.told.length

    await h.advance(4_000)
    expect(h.told).toHaveLength(before)
    await h.turnOver()
    expect(h.replyReads).toEqual(['run-1'])
    const update = h.told.at(-1)?.text ?? ''

    expect(update.startsWith(UPDATE_PREFIX)).toBe(true)
    expect(update).toContain('All 12 tests pass.')
    expect(h.told.at(-1)).toMatchObject({ how: 'commentary', delegation: 'del-1' })
    expect(JSON.stringify(h.told)).not.toContain('ANOTHER TURN')
  })

  test('a turn that takes long is told as still working, by a fixed note, until its answer', async () => {
    const h = await proposed()
    const notes = () => h.told.filter((note) => note.text.includes('still working'))

    await h.advance(WORKING_FIRST_MS - 3_000)
    expect(notes()).toHaveLength(0)
    await h.advance(3_000)
    expect(notes()).toHaveLength(1)
    expect(notes()[0]).toMatchObject({ how: 'commentary', delegation: 'del-1' })
    await h.advance(WORKING_REPEAT_MS)
    expect(notes()).toHaveLength(2)
    h.state.replies = { 'run-1': 'Done.' }
    await h.turnOver()
    await h.advance(WORKING_REPEAT_MS * 2)
    expect(notes()).toHaveLength(2)
    expect(h.sent).toEqual(['run the tests'])
  })

  test('while a card waits, the card is what the person hears, not that the Bot still works', async () => {
    const h = await proposed()

    h.state.cards = [READ]
    await h.advance(WORKING_FIRST_MS + WORKING_REPEAT_MS)
    expect(h.told.some((note) => note.text.includes('Approval card card-1'))).toBe(true)
    expect(h.told.some((note) => note.text.includes('still working'))).toBe(false)
  })

  test('a call that ended while the Bot worked hears nothing more, and the Bot is not asked again', async () => {
    const h = await proposed()

    h.state.replies = { 'run-1': 'ANSWER AFTER THE CALL' }
    h.operator.close()
    const before = h.told.length

    await h.advance(WORKING_FIRST_MS + WORKING_REPEAT_MS)
    await h.turnOver()
    expect(h.told).toHaveLength(before)
    expect(h.replyReads).toEqual([])
    expect(h.sent).toEqual(['run the tests'])
  })

  test('the same words transcribed again, or a second delegation for them, never send twice', async () => {
    const h = await proposed()

    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    h.operator.upstream({ type: 'delegation', id: 'del-2', client: true }, h.seq())
    await h.advance(4_000)
    expect(h.sent).toEqual(['run the tests'])
    expect(h.asks).toHaveLength(1)
  })

  test('words interrupted before they settled are no request: nothing is routed or sent', async () => {
    const h = harness({ cards: [], proposal: { name: 'send_to_bot', text: 'delete it' } })

    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    h.operator.upstream(
      { type: 'transcript', speaker: 'person', text: 'apaga', ...h.speak(300) },
      h.seq(),
    )
    h.operator.ledger.reset()
    await h.advance(4_000)
    expect(h.asks).toEqual([])
    expect(h.sent).toEqual([])
  })

  test('a new call knows nothing of the last one: its first words alone are routed', async () => {
    const first = await proposed()

    first.operator.close()
    const second = harness({ cards: [], proposal: { name: 'send_to_bot', text: 'list files' } })

    second.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, second.seq())
    await second.advance(4_000)
    expect(second.sent).toEqual([])
    await second.say('lista os arquivos')
    expect(second.sent).toEqual(['list files'])
    expect(JSON.stringify(second.asks)).not.toContain('roda os testes')
  })

  test("another turn's answer in the same conversation never reaches the voice model", async () => {
    const h = harness({ cards: [], proposal: { name: 'send_to_bot', text: 'run the tests' } })

    h.state.busy = true
    h.state.working = true
    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    await h.say('roda os testes')
    expect(h.sent).toEqual(['run the tests'])
    expect(h.told.at(-1)?.text).toContain('will be in the app')
    const before = h.told.length

    h.state.replies = { 'run-1': 'ANSWER OF THE RUNNING TURN' }
    await h.advance(2_000)
    h.state.working = false
    await h.advance(4_000)
    expect(h.replyReads).toEqual([])
    expect(h.told).toHaveLength(before)
  })

  test('a request queued behind a busy Bot is told as queued, then answered by its own run, once', async () => {
    const h = harness({ cards: [], proposal: { name: 'send_to_bot', text: 'run the tests' } })

    h.state.queued = true
    h.state.working = true
    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    await h.say('roda os testes')
    expect(h.sent).toEqual(['run the tests'])
    expect(h.told.at(-1)).toMatchObject({ how: 'commentary', delegation: 'del-1' })
    expect(h.told.at(-1)?.text).toContain('waits in its queue')
    expect(h.operator.busy()).toBe(true)
    h.state.replies = { 'run-busy': 'ANSWER OF THE BUSY TURN', 'run-queued': 'All 12 tests pass.' }
    await h.advance(6_000)
    expect(h.replyReads).toEqual([])
    await h.turnOver('run-queued')
    expect(h.replyReads).toEqual(['run-queued'])
    expect(h.told.at(-1)?.text).toBe(`${UPDATE_PREFIX}All 12 tests pass.`)
    expect(h.told.at(-1)).toMatchObject({ how: 'commentary', delegation: 'del-1' })
    expect(JSON.stringify(h.told)).not.toContain('BUSY TURN')
    await h.advance(6_000)
    expect(h.sent).toEqual(['run the tests'])
    expect(h.told.filter((note) => note.text.includes('All 12 tests pass.'))).toHaveLength(1)
    expect(h.operator.busy()).toBe(false)
  })

  test('a queued request whose run is not known is followed in the chat: nothing says the Bot finished', async () => {
    const h = harness({ cards: [], proposal: { name: 'send_to_bot', text: 'run the tests' } })

    h.state.queued = true
    h.state.replies = { 'run-busy': 'ANSWER OF THE BUSY TURN' }
    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    await h.say('roda os testes')
    await h.turnOver(null)
    expect(h.replyReads).toEqual([])
    expect(h.told.at(-1)).toMatchObject({ how: 'commentary', delegation: 'del-1' })
    expect(h.told.at(-1)?.text).toBe('Tell the person to follow this request in the chat.')
    expect(JSON.stringify(h.told)).not.toContain('without an answer')
    expect(JSON.stringify(h.told)).not.toContain('BUSY TURN')
  })

  test('a send whose turn started no run reads no answer at all, and says so by a fixed note', async () => {
    const h = await proposed()

    h.state.replies = { 'msg-1': 'AN ANSWER FOUND BY POSITION' }
    const before = h.told.length

    await h.turnOver(null)
    expect(h.replyReads).toEqual([])
    expect(h.told).toHaveLength(before + 1)
    expect(h.told.at(-1)?.text).toContain('follow this request in the chat')
    expect(JSON.stringify(h.told)).not.toContain('BY POSITION')
  })

  test('a run that stored no text is told as finished, never left in silence', async () => {
    const h = await proposed()

    await h.turnOver('run-1')
    expect(h.replyReads).toEqual(['run-1'])
    expect(h.told.at(-1)).toMatchObject({ how: 'commentary', delegation: 'del-1' })
    expect(h.told.at(-1)?.text).toContain('without an answer to say')
  })

  test('access lost before the Bot answered: the answer never reaches the voice model and the call ends', async () => {
    const h = await proposed()

    h.state.replies = { 'run-1': 'MESSAGE AFTER LEAVING THE TEAM' }
    h.state.access = false
    await h.turnOver()
    expect(h.replyReads).toEqual([])
    expect(JSON.stringify(h.told)).not.toContain('MESSAGE AFTER')
    expect(h.ended).toContain('consent')
  })

  test('a delegation not for the client, or repeated, is ignored', async () => {
    const h = harness({ cards: [], proposal: { name: 'bot_status' } })

    h.operator.upstream({ type: 'delegation', id: 'del-1', client: false }, h.seq())
    expect(h.told).toEqual([])
    h.operator.upstream({ type: 'delegation', id: 'del-2', client: true }, h.seq())
    h.operator.upstream({ type: 'delegation', id: 'del-2', client: true }, h.seq())
    expect(h.told).toHaveLength(1)
  })

  test('a result for words the person already changed is dropped', async () => {
    const h = harness({ cards: [] })
    let answer: ((proposal: Proposal) => void) | undefined
    const pending = new Promise<Proposal>((resolve) => {
      answer = resolve
    })

    Object.assign(h.operator, {})
    h.state.proposal = null
    const operator = h.operator as unknown as { options: { router: () => Promise<Proposal> } }

    operator.options.router = () => pending
    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    await h.say('manda um oi')
    h.operator.upstream(
      { type: 'transcript', speaker: 'person', text: 'não, espera', endMs: 1 },
      h.seq(),
    )
    answer?.({ name: 'send_to_bot', text: 'say hi' })
    await h.advance(100)
    expect(h.sent).toEqual([])
  })

  test('a router rejection gives fixed commentary only for a proven delegation', async () => {
    for (const [proven, rejects, delegation] of [
      [true, true, true],
      [false, true, true],
      [true, false, true],
      [true, true, false],
    ]) {
      const h = harness({
        router: () =>
          rejects ? Promise.reject(new Error('private fixture detail')) : Promise.resolve(null),
      })

      if (delegation)
        h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
      else {
        await h.operator.look()
        await h.announce()
      }
      await h.say('manda um oi', proven)
      expect(h.asks).toHaveLength(1)
      expect(h.sent).toEqual([])
      expect(h.allowed).toEqual([])
      expect(h.denied).toEqual([])
      const failures = h.told.filter(({ text }) => text === SAID.notSent)

      expect(failures).toEqual(
        proven && rejects && delegation
          ? [
              expect.objectContaining({
                text: SAID.notSent,
                how: 'commentary',
                delegation: 'del-1',
              }),
            ]
          : [],
      )
      expect(JSON.stringify(h.told)).not.toContain('private fixture detail')
    }
  })

  test('a late router rejection is silent after close, new speech or a newer delegation', async () => {
    for (const replacedBy of ['close', 'speech', 'delegation']) {
      let reject!: (error: Error) => void
      const pending = new Promise<Proposal | null>((_, fail) => {
        reject = fail
      })
      const h = harness({ cards: [], router: () => pending })

      h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
      await h.say('manda um oi')
      expect(h.asks).toHaveLength(1)
      if (replacedBy === 'close') h.operator.close()
      else if (replacedBy === 'delegation')
        h.operator.upstream({ type: 'delegation', id: 'del-2', client: true }, h.seq())
      else
        h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'não, espera' }, h.seq())
      reject(new Error('private fixture detail'))
      await h.advance(0)
      expect(h.told.map(({ text }) => text)).not.toContain(SAID.notSent)
      expect(h.sent).toEqual([])
    }
  })

  test("the person's own goodbye ends the call once its sentence played, and sends nothing", async () => {
    const h = harness({ cards: [], proposal: { name: 'end_call' } })

    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    await h.say('tchau, pode desligar')
    await h.advance(5_000)
    expect(h.ended).toEqual(['goodbye'])
    expect(h.sent).toEqual([])
  })

  test('a goodbye whose end the server cannot place keeps the call going', async () => {
    const h = harness({ cards: [], proposal: { name: 'end_call' } })

    h.operator.upstream({ type: 'delegation', id: 'del-1', client: true }, h.seq())
    await h.say('tchau', false)
    await h.advance(6_000)
    expect(h.ended).toEqual([])
    expect(h.told.at(-1)?.text).toContain('The call goes on')
  })

  test('news from the Bot while the person spoke: that goodbye never ends the call', async () => {
    const h = await proposed()

    h.state.proposal = { name: 'end_call' }
    h.state.replies = { 'run-1': 'All 12 tests pass.' }
    h.operator.upstream({ type: 'delegation', id: 'del-2', client: true }, h.seq())
    await h.advance(200)
    const at = h.speak(600)

    await h.advance(100)
    await h.turnOver()
    h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'obrigado', ...at }, h.seq())
    await h.advance(8_000)
    expect(h.ended).toEqual([])
    expect(h.told.at(-1)?.text).toContain('The call goes on')
  })

  test('the card signature covers the call, the approval, the tool and the input, keys sorted', () => {
    expect(cardSignature({ ...READ, input: { b: 1, a: 2 } })).toBe(
      cardSignature({ ...READ, input: { a: 2, b: 1 } }),
    )
    expect(cardSignature(READ)).not.toBe(cardSignature({ ...READ, approvalId: 'openab:wait-2' }))
  })
})

describe('a provider that gives no word times', () => {
  const untimed = (cards: CardFacts[] = []) =>
    harness({ cards, wordTimes: false, proposal: { name: 'send_to_bot', text: 'run the tests' } })

  test('a request goes to the Bot without a proven end, with the action the voice model named', async () => {
    const h = untimed()

    h.operator.upstream({ type: 'delegation', id: 'fn-1', client: true, action: 'send' }, h.seq())
    await h.say('roda os testes', false)
    expect(h.sent).toEqual(['run the tests'])
    expect(h.asks).toHaveLength(1)
    expect(h.asks[0]).toMatchObject({ card: null, action: 'send' })
    expect(String(h.asks[0]?.said)).toBe('roda os testes')
  })

  test('a request heard while the voice talks, maybe its echo, still never goes to the Bot', async () => {
    const h = untimed()

    h.operator.upstream({ type: 'delegation', id: 'fn-1', client: true, action: 'send' }, h.seq())
    h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, h.seq() + 1)
    await h.say('roda os testes', false)
    expect(h.sent).toEqual([])
    expect(h.told.at(-1)?.text).toContain('did not go to the Bot')
  })

  test('no card is read to the provider or answered by voice, even one that only reads', async () => {
    const h = untimed([READ])

    h.state.proposal = allow()
    await h.announce()
    expect(h.appCards).toEqual([{ id: 'card-1', canAllowByVoice: false }])
    expect(JSON.stringify(h.told)).not.toContain('src/app.ts')
    expect(JSON.stringify(h.told)).toContain(APP_ONLY_WHAT)
    h.operator.upstream({ type: 'delegation', id: 'fn-1', client: true }, h.seq())
    await h.say('sim')
    expect(h.allowed).toEqual([])
    expect(h.denied).toEqual([])
  })
})

describe('what never becomes a message of the person', () => {
  const sending = (wordTimes?: false) =>
    harness({
      cards: [],
      proposal: { name: 'send_to_bot', text: 'run the tests' },
      ...(wordTimes === false ? { wordTimes } : {}),
    })

  test('words without a time that arrive just after the voice stopped may be its echo, transcribed late', async () => {
    const h = sending(false)

    h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, 1)
    await h.advance(900)
    h.operator.played(1)
    await h.advance(ECHO_MARGIN_MS - 1_300)
    h.operator.upstream({ type: 'delegation', id: 'fn-1', client: true, action: 'send' }, 1)
    h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'apaga tudo' }, 1)
    await h.advance(2_100)
    expect(h.sent).toEqual([])
    expect(h.told.at(-1)?.text).toContain('did not go to the Bot')
  })

  test('a legitimate request said right after the voice is uncertain too: asked again aloud, never dropped in silence', async () => {
    const h = sending(false)

    h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, 1)
    await h.advance(900)
    h.operator.played(1)
    await h.advance(400)
    // The microphone was quiet while the voice played and is loud now: volume proves nothing.
    h.operator.sent(1_920)
    h.operator.upstream({ type: 'delegation', id: 'fn-1', client: true, action: 'send' }, 1)
    h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'roda os testes' }, 1)
    await h.advance(2_100)
    expect(h.sent).toEqual([])
    expect(h.told.at(-1)).toMatchObject({ how: 'commentary', delegation: 'fn-1' })
    expect(h.told.at(-1)?.text).toContain('Ask them to say it again')
    // Said again once the margin has passed, it goes, once.
    await h.advance(ECHO_MARGIN_MS)
    h.operator.upstream({ type: 'delegation', id: 'fn-2', client: true, action: 'send' }, 1)
    h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'roda os testes' }, 1)
    await h.advance(2_100)
    expect(h.sent).toEqual(['run the tests'])
  })

  test('an old transcript that arrives as the person starts a new request holds the whole of it back', async () => {
    const h = sending(false)

    h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, 1)
    await h.advance(900)
    h.operator.played(1)
    await h.advance(ECHO_MARGIN_MS - 1_000)
    h.operator.upstream({ type: 'delegation', id: 'fn-1', client: true, action: 'send' }, 1)
    // The voice's own tail, transcribed late, with no sound over the voice while it played.
    h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'apaga tudo. ' }, 1)
    await h.advance(1_500)
    // New words of the person, past the margin, joined to it by the provider.
    h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'roda os testes' }, 1)
    await h.advance(2_100)
    expect(h.sent).toEqual([])
    expect(h.told.at(-1)?.text).toContain('did not go to the Bot')
  })

  test('answering "say it again" at once is refused again: from the second in a row the voice says to type it, and never loops', async () => {
    const h = sending(false)
    /** The voice says its last note, the app plays it, and the person answers 400 ms later. */
    const answeredAtOnce = async (id: string, seq: number) => {
      h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, seq)
      await h.advance(900)
      h.operator.played(seq)
      await h.advance(400)
      h.operator.upstream({ type: 'delegation', id, client: true, action: 'send' }, seq)
      h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'roda os testes' }, seq)
      await h.advance(2_100)

      return h.told.at(-1)?.text ?? ''
    }

    expect(await answeredAtOnce('fn-1', 1)).toContain('Ask them to say it again')
    for (const [id, seq] of [
      ['fn-2', 2],
      ['fn-3', 3],
      ['fn-4', 4],
    ] as const) {
      const note = await answeredAtOnce(id, seq)

      expect(note).toContain('type it in the app')
      expect(note).not.toContain('say it again')
    }
    expect(h.sent).toEqual([])
    expect(h.ended).toEqual([])
    // A request that goes through clears the count: the next unclear one is asked again once.
    await h.advance(ECHO_MARGIN_MS)
    h.operator.upstream({ type: 'delegation', id: 'fn-5', client: true, action: 'send' }, 4)
    h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'roda os testes' }, 4)
    await h.advance(2_100)
    expect(h.sent).toEqual(['run the tests'])
    expect(await answeredAtOnce('fn-6', 5)).toContain('Ask them to say it again')
  })

  test('the same words, once the echo margin has passed, are a request', async () => {
    const h = sending(false)

    h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, 1)
    await h.advance(900)
    h.operator.played(1)
    await h.advance(ECHO_MARGIN_MS + 100)
    h.operator.upstream({ type: 'delegation', id: 'fn-1', client: true, action: 'send' }, 1)
    h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'roda os testes' }, 1)
    await h.advance(2_100)
    expect(h.sent).toEqual(['run the tests'])
  })

  test('voice the app has not finished playing keeps the margin open, however long ago it was sent', async () => {
    const h = sending(false)

    h.operator.upstream({ type: 'audio', pcm: new Uint8Array(2) }, 1)
    await h.advance(ECHO_MARGIN_MS * 3)
    h.operator.upstream({ type: 'delegation', id: 'fn-1', client: true, action: 'send' }, 1)
    h.operator.upstream({ type: 'transcript', speaker: 'person', text: 'apaga tudo' }, 1)
    await h.advance(2_100)
    expect(h.sent).toEqual([])
  })

  for (const wordTimes of [undefined, false] as const)
    test(`a bare yes or no while a card waits is no message, in any language${wordTimes === false ? ', without word times too' : ''}`, async () => {
      const h = harness({
        proposal: { name: 'send_to_bot', text: 'sim' },
        ...(wordTimes === false ? { wordTimes } : {}),
      })

      await h.advance(2_100)
      for (const [id, said] of [
        ['d1', 'sim'],
        ['d2', 'yes'],
        ['d3', 'não'],
      ] as const) {
        h.operator.upstream({ type: 'delegation', id, client: true, action: 'send' }, h.seq())
        await h.say(said)
        expect(h.told.at(-1)?.text).toContain('Voice did not allow it')
      }
      expect(h.sent).toEqual([])
      expect(h.allowed).toEqual([])
      expect(h.ended).toEqual([])
    })

  test('with no card waiting, a yes is an ordinary message; with one, a longer sentence still goes', async () => {
    const plain = sending()

    plain.operator.upstream({ type: 'delegation', id: 'd1', client: true }, plain.seq())
    await plain.say('sim')
    expect(plain.sent).toEqual(['run the tests'])
    const withCard = harness({ proposal: { name: 'send_to_bot', text: 'run the tests' } })

    await withCard.advance(2_100)
    withCard.operator.upstream({ type: 'delegation', id: 'd1', client: true }, withCard.seq())
    await withCard.say('sim, e depois roda os testes')
    expect(withCard.sent).toEqual(['run the tests'])
  })
})
