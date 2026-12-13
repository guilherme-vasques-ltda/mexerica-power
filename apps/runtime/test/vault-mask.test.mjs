import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { rememberVaultValue, vaultMasker } from '../image/mexerica/vault-mask.mjs'

// Built at run time, so no scanner reads a key shape in this file.
const value = ['Qz8', 'Lm2Xv9', 'Rt4Kp7Wn1', 'Bs6Hj3Yd5', 'Fc0Gu'].join('')
const MASK = '[vault:BOAT_API_KEY]'

function masked(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vault-mask-'))
  const file = join(dir, 'masks.json')

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  rememberVaultValue(file, 'BOAT_API_KEY', value)

  return { file, masker: vaultMasker(file) }
}

test('the prints file holds no value and only its owner reads it', (t) => {
  const { file } = masked(t)
  const raw = readFileSync(file, 'utf8')

  assert.equal(raw.includes(value), false)
  assert.equal(raw.includes(value.slice(0, 16)), false)
  assert.equal(raw.includes(Buffer.from(value).toString('base64')), false)
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
})

test('the value is masked as it is, cut, and encoded', (t) => {
  const { masker } = masked(t)
  const bytes = Buffer.from(value)

  for (const shown of [
    value,
    value.slice(0, 16),
    value.slice(-16),
    bytes.toString('base64'),
    bytes.toString('base64url'),
    bytes.toString('hex'),
    bytes.toString('hex').toUpperCase(),
    encodeURIComponent(`${value}/x`).replace('%2Fx', ''),
  ])
    assert.equal(masker.text(`before ${shown} after`), `before ${MASK} after`, shown)
  // Inside a longer base64 text, at every byte offset (Basic auth's user:password).
  for (const prefix of ['u:', 'us:', 'use:']) {
    const encoded = Buffer.from(`${prefix}${value}!`).toString('base64')

    assert.ok(masker.text(encoded).includes(MASK), prefix)
  }
})

test('a value broken across lines is masked whole', (t) => {
  const { masker } = masked(t)

  assert.equal(masker.text(`a ${value.slice(0, 12)}\n${value.slice(12)} b`), `a ${MASK} b`)
  assert.equal(masker.text(`${value.slice(0, 9)}\\\n${value.slice(9)}`), MASK)
})

test('text without a value, and a runtime with no prints, are left as they are', (t) => {
  const { masker } = masked(t)
  const text = 'nothing secret here, only words and 12345678'

  assert.equal(masker.text(text), text)
  assert.equal(vaultMasker(undefined).text(`x ${value}`), `x ${value}`)
  assert.equal(vaultMasker(join(tmpdir(), 'no-such-masks.json')).text(value), value)
  const message = { a: 1 }

  assert.deepEqual(vaultMasker(undefined).messages(message), [message])
  assert.equal(vaultMasker(undefined).messages(message)[0], message)
})

test('every string of an outgoing message is masked, its shape kept', (t) => {
  const { masker } = masked(t)
  const update = {
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      update: {
        sessionUpdate: 'tool_call_update',
        status: 'completed',
        content: [{ type: 'content', content: { type: 'text', text: `key=${value}` } }],
        rawOutput: { output: `${value}\n`, exit_code: 0 },
      },
    },
  }

  assert.deepEqual(masker.messages(update), [
    {
      ...update,
      params: {
        update: {
          ...update.params.update,
          content: [{ type: 'content', content: { type: 'text', text: `key=${MASK}` } }],
          rawOutput: { output: `${MASK}\n`, exit_code: 0 },
        },
      },
    },
  ])
})

test('a value saved again replaces its prints, and the file is read again when it changes', (t) => {
  const { file, masker } = masked(t)
  const other = ['Wd4', 'Kx7Pq2', 'Nm5Tr8Vb', 'Lc3Hy6Gz', '1Js'].join('')

  assert.equal(masker.text(other), other)
  rememberVaultValue(file, 'OTHER_KEY', other)
  assert.equal(masker.text(other), '[vault:OTHER_KEY]')
  assert.equal(masker.text(value), MASK)
})

test('a megabyte of output is masked quickly', (t) => {
  const { masker } = masked(t)
  const big = `${'ordinary output line\n'.repeat(50_000)}${value}`
  const started = performance.now()

  assert.ok(masker.text(big).endsWith(MASK))
  assert.ok(performance.now() - started < 2000)
})

const chunk = (sessionId, text, kind = 'agent_message_chunk') => ({
  jsonrpc: '2.0',
  method: 'session/update',
  params: { sessionId, update: { sessionUpdate: kind, content: { type: 'text', text } } },
})
const textOf = (sent) =>
  sent
    .filter((m) => m.params?.update?.sessionUpdate === 'agent_message_chunk')
    .map((m) => m.params.update.content.text)
    .join('')

for (const size of [1, 2, 3, 4])
  test(`a value streamed in pieces of ${size} is masked once put back together`, (t) => {
    const { masker } = masked(t)
    const reply = `here it is: ${value} and done`
    const sent = []

    for (let at = 0; at < reply.length; at += size)
      sent.push(...masker.messages(chunk('s1', reply.slice(at, at + size))))
    // The prompt's response ends the turn and lets the held tail out.
    sent.push(...masker.messages({ jsonrpc: '2.0', id: 7, result: { stopReason: 'end_turn' } }))

    assert.equal(textOf(sent), `here it is: ${MASK} and done`)
    assert.equal(JSON.stringify(sent).includes(value.slice(0, MIN_PIECE)), false)
    assert.deepEqual(sent.at(-1), { jsonrpc: '2.0', id: 7, result: { stopReason: 'end_turn' } })
  })

const MIN_PIECE = 12

test('streams are kept apart: another session waits for its own turn to end', (t) => {
  const { masker } = masked(t)
  const sent = [
    ...masker.messages(chunk('s1', `a ${value.slice(0, 10)}`)),
    ...masker.messages(chunk('s2', 'other session text')),
    ...masker.messages(chunk('s1', `${value.slice(10)} b`)),
    ...masker.messages({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: 's1', update: { sessionUpdate: 'tool_call', toolCallId: 't1' } },
    }),
  ]
  const s2Before = sent.some((m) => m.params?.sessionId === 's2')

  sent.push(...masker.messages({ jsonrpc: '2.0', id: 3, result: {} }))
  const s1 = sent.filter((m) => m.params?.sessionId === 's1' && m.params.update.content)

  assert.equal(s1.map((m) => m.params.update.content.text).join(''), `a ${MASK} b`)
  assert.ok(sent.some((m) => m.params?.update?.sessionUpdate === 'tool_call'))
  // s1's update did not release s2's tail; the turn's end did.
  assert.equal(s2Before, false)
  assert.equal(
    sent
      .filter((m) => m.params?.sessionId === 's2')
      .map((m) => m.params.update.content.text)
      .join(''),
    'other session text',
  )
})

test('streamed terminal output is masked across pieces too', (t) => {
  const { masker } = masked(t)
  const piece = (text) => ({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 's1',
      update: { sessionUpdate: 'tool_call_update', toolCallId: 't1', terminal_output: text },
    },
  })
  const sent = [
    ...masker.messages(piece(value.slice(0, 3))),
    ...masker.messages(piece(value.slice(3))),
    ...masker.messages({ jsonrpc: '2.0', id: 1, result: {} }),
  ]
  const output = sent
    .map((m) => m.params?.update?.terminal_output)
    .filter((text) => typeof text === 'string')
    .join('')

  assert.equal(output, MASK)
})

test('prints already read keep masking when the file goes missing or is emptied', (t) => {
  const { file } = masked(t)
  let lost = 0
  const masker = vaultMasker(file, { onLost: () => lost++ })

  assert.equal(masker.text(value), MASK)
  writeFileSync(file, JSON.stringify({ key: '00', items: {} }))
  assert.equal(masker.text(value), MASK)
  rmSync(file)
  assert.equal(masker.text(value), MASK)
  assert.equal(masker.text(value), MASK)
  assert.equal(lost, 1)
})

test("a thought between two pieces of the reply does not let the reply's tail out", (t) => {
  const { masker } = masked(t)
  const sent = [
    ...masker.messages(chunk('s1', `a ${value.slice(0, 10)}`)),
    ...masker.messages(chunk('s1', 'pondering', 'agent_thought_chunk')),
    ...masker.messages(chunk('s1', `${value.slice(10)} b`)),
    ...masker.messages({ jsonrpc: '2.0', id: 9, result: {} }),
  ]

  assert.equal(textOf(sent), `a ${MASK} b`)
  for (const m of sent)
    assert.equal(JSON.stringify(m).includes(value.slice(0, 10)), false, JSON.stringify(m))
})

test('one terminal between two pieces of another does not let its tail out; its end does', (t) => {
  const { masker } = masked(t)
  const piece = (toolCallId, text, status) => ({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 's1',
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId,
        terminal_output: text,
        ...(status ? { status } : {}),
      },
    },
  })
  const sent = [
    ...masker.messages(piece('A', value.slice(0, 10))),
    ...masker.messages(piece('B', 'other tool output')),
    ...masker.messages(piece('A', value.slice(10))),
    ...masker.messages({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 's1',
        update: { sessionUpdate: 'tool_call_update', toolCallId: 'A', status: 'completed' },
      },
    }),
  ]
  const of = (id) =>
    sent
      .filter(
        (m) =>
          m.params?.update?.toolCallId === id &&
          typeof m.params.update.terminal_output === 'string',
      )
      .map((m) => m.params.update.terminal_output)
      .join('')

  assert.equal(of('A'), MASK)
  // B's tail still waits: its tool has not ended, nor the turn.
  assert.equal(of('B'), '')
  sent.push(...masker.messages({ jsonrpc: '2.0', id: 2, result: {} }))
  assert.equal(of('B'), 'other tool output')
})
