import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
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

  assert.equal(vaultMasker(undefined).message(message), message)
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

  assert.deepEqual(masker.message(update), {
    ...update,
    params: {
      update: {
        ...update.params.update,
        content: [{ type: 'content', content: { type: 'text', text: `key=${MASK}` } }],
        rawOutput: { output: `${MASK}\n`, exit_code: 0 },
      },
    },
  })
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
