import { expect, test } from 'bun:test'

import { livePaceText } from '../voice-tuning'

import { startOpenAICall } from './openai-call'

import type { OpenProviderSocket } from '../provider-socket'
import type { CallTicket } from './limits'
import type { UpstreamEvent } from './upstream/types'

type Session = { input?: unknown[]; instructions: string; store: boolean }

const ticket: CallTicket = {
  id: 'call-1',
  userId: 'person',
  sessionId: 'conv-1',
  provider: 'openai',
  model: 'gpt-live-1.2',
  voice: 'marin',
  language: 'pt-BR',
  silenceSeconds: 60,
  delivery: { tone: 'calm' },
}

/** GPT-Live over sockets that close when the test says so. */
async function harness(allowed = () => Promise.resolve(true)) {
  const starts: Session[] = []
  const sockets: { say: (event: object) => void; vanish: () => void }[] = []
  const events: UpstreamEvent[] = []
  let refused = 0
  const open: OpenProviderSocket = () => {
    const listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()
    const emit = (type: string, data?: unknown) =>
      listeners.get(type)?.forEach((listener) => listener({ data }))
    const say = (event: object) => emit('message', JSON.stringify(event))

    sockets.push({ say, vanish: () => emit('close') })
    queueMicrotask(() => emit('open'))

    return {
      addEventListener: (type, listener) =>
        listeners.set(type, [...(listeners.get(type) ?? []), listener]),
      send: (data) => {
        const sent = JSON.parse(data) as { type: string; session: Session }

        if (sent.type !== 'session.start') return
        starts.push(sent.session)
        queueMicrotask(() => say({ type: 'session.started', session: {} }))
      },
      close: () => undefined,
    }
  }
  const upstream = await startOpenAICall({
    ticket,
    key: 'fixture-key',
    who: ['You are the Bot named "Financeiro".'],
    open,
    pace: () => 'slow',
    allowed,
    refuse: () => {
      refused++
      upstream.close()
    },
    check: () => Promise.resolve(),
    onEvent: (event) => events.push(event),
    signal: new AbortController().signal,
  })

  return { starts, sockets, events, refused: () => refused }
}

test('a call whose socket closes unannounced goes on: same voice and rules, the text of the call, the pace in use, and nothing stored', async () => {
  const h = await harness()

  h.sockets[0]?.say({ type: 'session.input_transcript.delta', delta: 'meu pedido é o 123' })
  h.sockets[0]?.say({ type: 'session.output_transcript.delta', delta: 'certo' })
  h.sockets[0]?.vanish()
  await Bun.sleep(20)
  expect(h.events.map(({ type }) => type)).toEqual([
    'transcript',
    'transcript',
    'reopening',
    'resumed',
  ])
  const [first, second] = h.starts

  expect(first).not.toHaveProperty('input')
  expect(first?.instructions).not.toContain(livePaceText('slow'))
  expect(second).toMatchObject({
    model: 'gpt-live-1.2',
    audio: { output: { voice: 'marin' } },
    store: false,
    input: [
      {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'meu pedido é o 123' }],
      },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'certo' }] },
    ],
  })
  expect(second?.instructions).toContain('Financeiro')
  expect(second?.instructions).toContain(livePaceText('slow'))
})

test.each([
  ['withdrawn', () => Promise.resolve(false)],
  ['not readable', () => Promise.reject(new Error('down'))],
])('with consent %s, no text of the call goes to a new session', async (_what, allowed) => {
  const h = await harness(allowed)

  h.sockets[0]?.say({ type: 'session.input_transcript.delta', delta: 'segredo' })
  h.sockets[0]?.vanish()
  await Bun.sleep(20)
  expect(h.refused()).toBe(1)
  expect(h.sockets).toHaveLength(1)
  expect(h.events.at(-1)).toEqual({ type: 'closed', reason: 'client' })
})
