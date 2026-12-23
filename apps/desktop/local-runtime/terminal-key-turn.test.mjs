import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  NO_AI,
  mexericaTerminalKeyTurn,
  withCodexNoAi,
  withTerminalKeyTurn,
} from './terminal-key-turn.mjs'

test('names the session by its folder alone, on any system', () => {
  for (const dir of ['/home/José/.openab/credentials/abc', 'C:\\Users\\José\\credentials\\abc']) {
    const env = { MEXERICA_TERMINAL_KEY: 'k', OPENAB_CREDENTIALS_DIR: dir }
    mexericaTerminalKeyTurn(env)
    assert.equal(env.MEXERICA_TERMINAL_TURN, 'abc')
    assert.equal(env.ANTHROPIC_CUSTOM_HEADERS, undefined)
  }
})

test('Claude Code sends it as a header', () => {
  const env = {
    MEXERICA_TERMINAL_KEY: 'k',
    ANTHROPIC_AUTH_TOKEN: 'k',
    OPENAB_CREDENTIALS_DIR: '/c/abc',
  }
  mexericaTerminalKeyTurn(env)
  assert.equal(env.ANTHROPIC_CUSTOM_HEADERS, 'x-mexerica-turn: abc')
})

test('an agent without the terminal key is left as it was', () => {
  const env = { OPENAB_CREDENTIALS_DIR: '/c/abc', ANTHROPIC_AUTH_TOKEN: 'own' }
  mexericaTerminalKeyTurn(env)
  assert.deepEqual(env, { OPENAB_CREDENTIALS_DIR: '/c/abc', ANTHROPIC_AUTH_TOKEN: 'own' })
})

test('runs first in the adapter, after its #! line', () => {
  const out = withTerminalKeyTurn('#!/usr/bin/env node\nimport x from "x"\n')
  assert.match(out, /^#!\/usr\/bin\/env node\nfunction mexericaTerminalKeyTurn/u)
  assert.match(out, /\nmexericaTerminalKeyTurn\(\)\nimport x from "x"\n$/u)
})

test('Codex fails a turn without an AI, and still writes its other errors', async () => {
  const source =
    '(RequestError) => ({ failure: null, async createErrorEvent(params) {\n return "said" } })'
  // eslint-disable-next-line no-eval -- the patch is source text
  const handler = (0, eval)(withCodexNoAi(source))({
    internalError: (data, message) => ({ data, message }),
  })
  const reply = JSON.stringify({ error: { message: NO_AI } })

  assert.equal(await handler.createErrorEvent({ error: { message: 'other' } }), 'said')
  assert.equal(handler.failure, null)
  assert.equal(await handler.createErrorEvent({ error: { message: reply } }), null)
  assert.equal(handler.failure.message, NO_AI)
  const relay = readFileSync(
    new URL('../electron/mexerica/terminal-key/relay.ts', import.meta.url),
    'utf8',
  )

  assert.ok(relay.includes(NO_AI))
  assert.throws(() => withCodexNoAi('createErrorEvent(moved)'))
})
