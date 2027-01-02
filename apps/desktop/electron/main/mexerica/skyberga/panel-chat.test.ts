// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { openOwnChat } from './own-chat.ts'
import { createPanelChat } from './panel-chat.ts'

import type { PanelReply } from './host-wire.ts'

const place = { teamId: 'team', conversationId: 'own' }
const crop = {
  type: 'transfer-upload',
  status: 'ready',
  groupId: 'a'.repeat(24),
  files: [{ fileName: 'Skyberga.png', size: 3, status: 'ready' }],
} as const
const part = { ...crop, files: [...crop.files] }
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

type Turn = {
  args: { streamId: string; sessionId: string; messages: unknown[] }
  say: (event: unknown) => void
  frame: (data: unknown) => void
  end: () => void
}

function setup() {
  const turns: Turn[] = []
  const replies: (PanelReply | null)[] = []
  const back: string[] = []
  const aborted: string[] = []
  const aloud: string[] = []
  const chat = createPanelChat({
    start: (args, hear) =>
      new Promise((resolve) => {
        const frame = (data: unknown) => hear({ type: 'sse', data })

        turns.push({ args, say: hear, frame, end: resolve })
      }),
    abort: async (streamId) => void aborted.push(streamId),
    locale: () => 'pt-BR',
    publish: (reply) => void replies.push(reply),
    giveBack: (text) => void back.push(text),
    aloud: (_id, answer, done) => void aloud.push(`${answer} ${done} ${replies.at(-1)?.status}`),
    cropWaitMs: 20,
    stopWaitMs: 50,
  })
  const parts = (turn: number) => (turns[turn]!.args.messages[0] as { parts: unknown[] }).parts

  return { chat, turns, replies, back, aborted, aloud, parts }
}

test('a local screen explanation never reaches the Agent and clears when its frame ends', async () => {
  const { chat, turns, replies } = setup()
  const frame = new AbortController()
  const text = '1. Botão. Na tela, o botão diz “Salvar”.'

  assert.equal(chat.localAnswer(text, frame.signal), true)
  await settle()
  assert.equal(turns.length, 0)
  assert.equal(replies.at(-1)?.text, text)
  frame.abort()
  assert.equal(replies.at(-1), null)
  chat.ask(place, 'outra conversa')
  assert.equal(chat.localAnswer(text, new AbortController().signal), false)
})

test('a request goes to the own conversation and its latest words come back', async () => {
  const { chat, turns, replies, parts } = setup()

  chat.ask(place, 'abre o Chrome')
  await settle()
  assert.equal(turns[0]?.args.sessionId, 'own')
  assert.deepEqual(parts(0), [{ type: 'text', text: 'abre o Chrome' }])
  assert.equal(replies.at(-1)?.status, 'working')
  const { frame, end } = turns[0]!

  frame({ type: 'text-start' })
  frame({ type: 'text-delta', delta: 'Vou ' })
  frame({ type: 'text-delta', delta: 'abrir.' })
  assert.equal(replies.at(-1)?.text, 'Vou abrir.')
  frame({ type: 'tool-input-start' })
  frame({ type: 'text-delta', delta: 'Abri o Chrome.' })
  end()
  await settle()
  const { status, text, waiting } = replies.at(-1)!

  assert.deepEqual(
    { status, text, waiting },
    { status: 'done', text: 'Abri o Chrome.', waiting: 0 },
  )
})

test('a request made during another waits in view and then goes by itself', async () => {
  const { chat, turns, replies } = setup()

  chat.ask(place, 'primeiro')
  await settle()
  chat.ask(place, 'segundo')
  await settle()
  assert.equal(turns.length, 1)
  assert.equal(replies.at(-1)?.waiting, 1)
  turns[0]!.end()
  await settle()
  assert.equal(turns.length, 2)
  assert.equal(replies.at(-1)?.waiting, 0)
})

test('the crop and the question about it are one message, and a crop alone still goes', async () => {
  const { chat, turns, parts } = setup()

  chat.attach(place, part)
  chat.ask(place, 'o que é isto?')
  await settle()
  assert.deepEqual(parts(0), [
    { type: 'data-attachment', data: part },
    { type: 'text', text: 'o que é isto?' },
  ])
  turns[0]!.end()
  await settle()
  chat.attach(place, part)
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.deepEqual(parts(1), [{ type: 'data-attachment', data: part }])
})

test('an explicitly uncaptioned crop does not wait for or take the next question', async () => {
  const { chat, turns, parts } = setup()

  chat.attach(place, part, true)
  await Promise.resolve()
  assert.equal(turns.length, 1)
  assert.deepEqual(parts(0), [{ type: 'data-attachment', data: part }])
  chat.ask(place, 'outra pergunta')
  turns[0]!.end()
  await settle()
  assert.deepEqual(parts(1), [{ type: 'text', text: 'outra pergunta' }])
})

test('stopping right after an uncaptioned crop aborts it and drops the queue', async () => {
  const { chat, turns, replies, aborted } = setup()

  chat.attach(place, part, true)
  await Promise.resolve()
  const sent = turns[0]!

  chat.ask(place, 'pergunta na fila')
  chat.attach(place, part, true)
  assert.equal(replies.at(-1)?.waiting, 2)
  chat.end()
  assert.deepEqual(aborted, [sent.args.streamId])
  assert.equal(chat.current(), null)
  sent.frame({ type: 'text-delta', delta: 'resposta tardia' })
  sent.end()
  await settle()
  assert.equal(chat.current(), null)
  assert.equal(turns.length, 1)
})

test('words that never arrived go back to the box, and those that did are not offered again', async () => {
  const { chat, turns, replies, back } = setup()

  chat.ask(place, 'sem rede')
  await settle()
  turns[0]!.say({ type: 'error', error: 'offline' })
  turns[0]!.end()
  await settle()
  assert.equal(replies.at(-1)?.status, 'failed')
  assert.deepEqual(back, ['sem rede'])
  chat.ask(place, 'caiu no meio')
  await settle()
  turns[1]!.frame({ type: 'start' })
  turns[1]!.say({ type: 'chat-unconfirmed' })
  turns[1]!.end()
  await settle()
  assert.equal(replies.at(-1)?.status, 'failed')
  assert.deepEqual(back, ['sem rede'])
})

test('the end of the session stops the turn, drops what waited and holds the next until it is over', async () => {
  const { chat, turns, replies, aborted } = setup()

  chat.ask(place, 'um')
  await settle()
  chat.ask(place, 'dois')
  chat.end()
  assert.deepEqual(aborted, [turns[0]!.args.streamId])
  assert.equal(replies.at(-1), null)
  turns[0]!.frame({ type: 'text-delta', delta: 'tarde demais' })
  assert.equal(replies.at(-1), null)
  chat.ask(place, 'outra sessão')
  await settle()
  assert.equal(turns.length, 1, 'the stopped turn is still leaving')
  turns[0]!.end()
  await settle()
  assert.equal(turns.length, 2)
  assert.match(JSON.stringify(turns[1]!.args.messages), /outra sessão/)
})

test('the server says which conversation is its own, or why there is none', async () => {
  const scope = { teamId: 'time 1', deviceId: 'mac', locale: 'pt-BR' }
  const calls: unknown[] = []
  const answer = (status: number, value?: unknown) =>
    (async (
      method: string,
      route: string,
      body: unknown,
      opts?: { onHttpError?: (s: number) => void },
    ) => {
      calls.push([method, route, body])
      if (status === 200) return value
      if (status) opts?.onHttpError?.(status)
      throw new Error('refused')
    }) as Parameters<typeof openOwnChat>[0]

  assert.deepEqual(await openOwnChat(answer(200, { conversationId: 'own' }), scope), {
    conversationId: 'own',
  })
  assert.deepEqual(calls, [
    ['POST', '/teams/time%201/skyberga/chat', { deviceId: 'mac', locale: 'pt-BR' }],
  ])
  for (const [status, refused] of [
    [404, 'not_offered'],
    [403, 'not_seen'],
    [500, 'unreachable'],
    [0, 'unreachable'],
  ] as const)
    assert.deepEqual(await openOwnChat(answer(status), scope), { refused })
  assert.deepEqual(await openOwnChat(answer(200, {}), scope), { refused: 'unreachable' })
})

test('what the app asks by itself carries its mark, and the panel says nothing of it', async () => {
  const { chat, turns, replies, back } = setup()
  const help = chat.help(place, 'Not found: 2. Click Sales')!

  await settle()
  const [message] = turns[0]!.args.messages as { id: string; metadata: unknown }[]

  assert.deepEqual([message?.id, message?.metadata], [help.messageId, { savedHelp: true }])
  turns[0]!.frame({ type: 'text-delta', delta: 'Achei.' })
  turns[0]!.end()
  assert.equal(await help.ended, 'done')
  assert.deepEqual([replies, back], [[], []])
  chat.ask(place, 'oi')
  await settle()
  assert.equal((turns[1]!.args.messages[0] as { metadata?: unknown }).metadata, undefined)
  assert.equal(chat.help(place, 'mais'), null)
})

test('a request of the person ends what the app was asking', async () => {
  const { chat, turns, aborted, parts } = setup()
  const help = chat.help(place, 'Not found: 2. Click Sales')!

  await settle()
  chat.ask(place, 'outra coisa')
  assert.equal(await help.ended, 'failed')
  turns[0]!.end()
  await settle()
  assert.deepEqual(aborted, [turns[0]!.args.streamId])
  assert.deepEqual(parts(1), [{ type: 'text', text: 'outra coisa' }])
  help.stop()
  await settle()
  assert.equal(aborted.length, 1)
})

test('the end of the session ends it too', async () => {
  const { chat } = setup()
  const help = chat.help(place, 'Not found: 2. Click Sales')!

  await settle()
  chat.end()
  assert.equal(await help.ended, 'failed')
})

test('only a server that says so is passed what a saved request did not find', async () => {
  const opened = (answer: object) =>
    openOwnChat((async () => answer) as never, { teamId: 't', deviceId: 'd', locale: 'en' })

  assert.deepEqual(await opened({ conversationId: 'own' }), { conversationId: 'own' })
  assert.deepEqual(await opened({ conversationId: 'own', savedHelp: 1 }), {
    conversationId: 'own',
    savedHelp: true,
  })
})

test('only what was asked out loud is answered out loud, before the bar says it is over', async () => {
  const { chat, turns, aloud } = setup()

  for (const spoken of [false, true]) {
    chat.ask(place, 'que horas são', spoken)
    await settle()
    const { frame, end } = turns.at(-1)!

    frame({ type: 'text-delta', delta: 'Três horas.' })
    end()
    await settle()
  }
  assert.deepEqual(aloud, ['Três horas. false working', 'Três horas. true working'])
})
