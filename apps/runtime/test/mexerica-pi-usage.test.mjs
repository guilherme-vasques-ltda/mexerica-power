import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { runShim } from '../image/acp-shim.mjs'
import notices, { piNotice } from '../image/mexerica/pi-notices.mjs'
import { piTurnStart, piTurnUsage } from '../image/mexerica/pi-usage.mjs'

const usage = (input, cacheRead, output, more) => ({
  input,
  output,
  cacheRead,
  cacheWrite: 0,
  totalTokens: input + cacheRead + output,
  ...more,
})
const reply = (spent, model = 'big') => ({
  type: 'message',
  message: { role: 'assistant', provider: 'own', model, usage: spent, stopReason: 'stop' },
})
const lines = (...entries) => entries.map((entry) => `${JSON.stringify(entry)}\n`).join('')

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mexerica-pi-usage-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('a turn is every call Pi made in it, by model, and nothing from before it', (t) => {
  const file = join(folder(t), 's.jsonl')
  assert.equal(piTurnStart(undefined), 0)
  assert.equal(piTurnStart(file), 0)
  writeFileSync(file, lines(reply(usage(1000, 0, 1000))))
  const start = piTurnStart(file)
  assert.equal(piTurnUsage(file, start), undefined)
  appendFileSync(
    file,
    lines(
      // The summary made before the model answers belongs to the model of the conversation.
      { type: 'compaction', summary: 's', usage: usage(70, 0, 7) },
      reply(usage(60, 40, 5, { reasoning: 2 })),
      { type: 'message', message: { role: 'toolResult', usage: usage(3, 0, 1) } },
      reply(usage(0, 0, 0)),
      { type: 'model_change', provider: 'own', modelId: 'small' },
      reply(usage(10, 90, 4, { cacheWrite: 6 }), 'small'),
    ) + '{"type":"message","mess',
  )
  const spent = piTurnUsage(file, start)

  assert.deepEqual(spent.usage, {
    totalTokens: 296,
    inputTokens: 143,
    cachedReadTokens: 130,
    cachedWriteTokens: 6,
    outputTokens: 17,
    thoughtTokens: 2,
  })
  assert.deepEqual(
    spent.quota.model_usage.map(({ model, token_count }) => [model, token_count.totalTokens]),
    [
      ['own/big', 186],
      ['own/small', 110],
    ],
  )
})

const chunk = (text, _meta) => ({
  method: 'session/update',
  params: {
    sessionId: 's',
    update: {
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text },
      ...(_meta ? { _meta } : {}),
    },
  },
})
const notice = (text) => chunk(text, { piAcp: { notice: true } })
const notify = (text) => chunk(text, { piAcp: { notify: { level: 'info' } } })

test("pi-acp's own notices are no part of the answer, and the rest of it is", () => {
  for (const text of [
    'Retry finished, resuming.',
    'Context nearing limit, running automatic compaction...',
    'Automatic compaction finished; context was summarized to continue the session.',
    'Compaction completed.\nTokens before: 30003\n\nsummary',
    'Pi input UI request is not supported in ACP yet; cancelling it.',
    'Pi editor UI request is not supported in ACP yet; cancelling it.',
    'New version available: v1.13.0 (installed v1.12.0). Run: `npm i -g pi`',
  ])
    assert.equal(piNotice(notice(text)), undefined, text)
  for (const message of [
    chunk('Retry finished, resuming. I tried again.'),
    chunk('Retrying the build'),
    notify('Downloading Git Bash...\n\n'),
    { id: 1, result: {} },
  ])
    assert.equal(piNotice(message), message)
  const { update } = piNotice(
    notice('Retrying (attempt 1/3, waiting 2s)...'),
    () => 'overloaded',
  ).params
  assert.deepEqual(update, {
    sessionUpdate: 'session_info_update',
    _meta: {
      codex: {
        error: {
          message: 'Reconnecting... 1/3',
          additionalDetails: 'overloaded',
          willRetry: true,
        },
      },
    },
  })
})

test('an answer that says the words of a notice stays whole', () => {
  for (const text of [
    'Retry finished, resuming.',
    'Retrying...',
    'Compaction completed.\nTokens before: 9',
  ]) {
    const message = chunk(text)
    assert.equal(
      piNotice(message, () => 'overloaded'),
      message,
      text,
    )
  }
})

test('a summary shows as the step the other agents show', () => {
  const handlers = {}
  const shown = []
  notices({ on: (name, run) => (handlers[name] = run) })
  const ctx = { ui: { notify: (text) => shown.push(piNotice(notify(text)).params.update) } }
  // Pi reports a failure without a start for a conversation with nothing to summarize.
  handlers.session_compact_failed({ errorMessage: 'Nothing to compact' }, ctx)
  assert.equal(shown.length, 0)
  handlers.session_before_compact({}, ctx)
  handlers.session_compact({}, ctx)
  handlers.session_before_compact({}, ctx)
  handlers.session_compact_failed({ errorMessage: 'no answer' }, ctx)

  assert.deepEqual(
    shown.map(({ sessionUpdate, title, status }) => [sessionUpdate, title, status]),
    [
      ['tool_call', 'Context compacting', 'in_progress'],
      ['tool_call_update', 'Context compacted', 'completed'],
      ['tool_call', 'Context compacting', 'in_progress'],
      ['tool_call_update', 'Context compaction failed', 'failed'],
    ],
  )
  assert.equal(shown[0].toolCallId, shown[1].toolCallId)
  assert.notEqual(shown[1].toolCallId, shown[2].toolCallId)
  assert.equal(shown[3].rawOutput, 'no answer')
  assert.deepEqual(shown[0]._meta, { contextCompaction: true })
})

// Stands in for pi-acp: each prompt writes what the turn spent where Pi does, among its notices.
const AGENT = `
const { appendFileSync, mkdirSync } = require('node:fs')
const dir = process.env.PI_CODING_AGENT_DIR + '/sessions/--w--'
mkdirSync(dir, { recursive: true })
const write = (message) => console.log(JSON.stringify({ jsonrpc: '2.0', ...message }))
const say = (text, _meta) => write({ method: 'session/update', params: { sessionId: 's', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text }, _meta } } })
const notice = { piAcp: { notice: true } }
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) return
  if (method !== 'session/prompt') return write({ id, result: { sessionId: 's' } })
  const text = params.prompt.at(-1).text
  if (text === '/compact') return write({ id, error: { code: -32603, message: 'Internal error', data: { details: 'pi compact failed: Already compacted' } } })
  say('Retrying (attempt 1/3, waiting 2s)...', notice)
  say('hello')
  say('Retry finished, resuming.', notice)
  for (const input of text.split(',').map(Number))
    appendFileSync(dir + '/1_s.jsonl', JSON.stringify({ type: 'message', message: { role: 'assistant', provider: 'own', model: 'big', stopReason: 'stop', usage: { input, output: 1, cacheRead: 0, cacheWrite: 0 } } }) + '\\n')
  write({ id, result: { stopReason: 'end_turn' } })
})
`

test('each Pi answer carries what its own turn spent, also after the conversation is opened again', async (t) => {
  const home = folder(t)
  const input = new PassThrough()
  const output = new PassThrough()
  const replies = new Map()
  const updates = []
  const children = []
  runShim({
    provider: 'pi',
    input,
    output,
    runtimeEnv: { HOME: home, PATH: process.env.PATH },
    spawnAgent: (_command, env) => {
      const child = spawn(process.execPath, ['-e', AGENT], { env })
      children.push(child)
      return child
    },
    onExit: () => {},
    log: () => {},
  })
  t.after(() => children.forEach((child) => child.kill('SIGKILL')))
  createInterface({ input: output }).on('line', (line) => {
    const message = JSON.parse(line)
    if (message.method) updates.push(message.params.update)
    else replies.get(message.id)?.(message)
  })
  let id = 0
  const call = (method, params) => {
    const answer = new Promise((resolve) => replies.set(++id, resolve))
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    return answer
  }
  const prompt = async (text) =>
    call('session/prompt', { sessionId: 's', prompt: [{ type: 'text', text }] })
  await call('initialize', { protocolVersion: 1, clientCapabilities: {} })
  await call('session/new', { cwd: home, mcpServers: [] })

  const first = (await prompt('100,20')).result
  assert.equal(first.usage.inputTokens, 120)
  assert.equal(first.usage.outputTokens, 2)
  assert.equal(first._meta.quota.model_usage[0].model, 'own/big')
  assert.equal((await prompt('7')).result.usage.inputTokens, 7)
  await call('session/load', { sessionId: 's', cwd: home, mcpServers: [] })
  assert.equal((await prompt('9')).result.usage.inputTokens, 9)

  const text = updates.filter(({ sessionUpdate }) => sessionUpdate === 'agent_message_chunk')
  assert.deepEqual(
    text.map(({ content }) => content.text),
    ['hello', 'hello', 'hello'],
  )
  assert.equal(updates.filter(({ _meta }) => _meta?.codex?.error?.willRetry).length, 3)
  assert.match((await prompt('/compact')).error.data.details, /^Nothing to compact/u)
})
