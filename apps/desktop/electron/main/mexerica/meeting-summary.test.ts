import assert from 'node:assert/strict'
import test from 'node:test'

import { createMeetingSummary } from './meeting-summary.ts'

const transcript = 'Fechamos o pedido de janeiro com a ana@exemplo.invalid.'
const answer = JSON.stringify({
  title: 'Pedido',
  summary: ['O pedido foi fechado.'],
  decisions: [
    { text: 'Pedido fechado', quote: 'Fechamos o pedido de janeiro' },
    { text: 'Inventada', quote: 'Ninguém disse isto aqui' },
  ],
  nextSteps: [],
})
const session = { userId: 'u1', api: 'https://exemplo.invalid', epoch: 1 }

function setup(change: { key?: string | null; reply?: unknown; type?: string } = {}) {
  const sent: { url: string; body: Record<string, unknown> }[] = []
  const type = (change.type ?? 'openai-chat-completions') as 'anthropic-messages'
  const reply = change.reply ?? { choices: [{ message: { content: answer } }] }
  const summarize = createMeetingSummary({
    session: () => ({ ...session, signal: new AbortController().signal }),
    cards: () => [
      {
        provider: { id: 'a', name: 'Exemplo', models: ['modelo'], host: 'modelo.invalid' },
        type,
        baseUrl: 'https://modelo.invalid/v1',
        readKey: () => Promise.resolve(change.key === undefined ? 'chave-de-teste' : change.key),
      },
    ],
    send: ((url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(init?.body as string) as Record<string, unknown> })

      return Promise.resolve(Response.json(reply))
    }) as typeof fetch,
  })

  return { sent, summarize }
}

test('asks the connected model once, with no tools, and keeps only what was said', async () => {
  const { sent, summarize } = setup()
  const summary = await summarize('u1', transcript, 'pt-BR')

  assert.ok(summary && summary !== 'none')
  assert.deepEqual(
    summary.decisions.map(({ text }) => text),
    ['Pedido fechado'],
  )
  assert.equal(sent.length, 1)
  assert.equal(sent[0]?.url, 'https://modelo.invalid/v1/chat/completions')
  assert.equal('tools' in (sent[0]?.body ?? {}), false)
  assert.doesNotMatch(JSON.stringify(sent[0]?.body), /ana@exemplo/u)
})

test('speaks the other protocol too', async () => {
  const { sent, summarize } = setup({
    type: 'anthropic-messages',
    reply: { content: [{ type: 'text', text: answer }] },
  })
  const summary = await summarize('u1', transcript, 'pt-BR')

  assert.ok(summary && summary !== 'none')
  assert.equal(sent[0]?.url, 'https://modelo.invalid/v1/messages')
  assert.equal(typeof sent[0]?.body.system, 'string')
})

test('says there is no model, without sending a word, when no key can be read or the account changed', async () => {
  const empty = setup({ key: null })
  const other = setup()

  assert.equal(await empty.summarize('u1', transcript, 'pt-BR'), 'none')
  assert.equal(await other.summarize('u2', transcript, 'pt-BR'), 'none')
  assert.equal(empty.sent.length + other.sent.length, 0)
})

test('a broken answer is no summary, and is not paid for twice', async () => {
  const { sent, summarize } = setup({ reply: { choices: [{ message: { content: 'não sei' } }] } })

  assert.equal(await summarize('u1', transcript, 'pt-BR'), null)
  assert.equal(sent.length, 1)
})
