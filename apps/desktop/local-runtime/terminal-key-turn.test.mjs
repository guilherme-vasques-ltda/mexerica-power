import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mexericaTerminalKeyTurn, withTerminalKeyTurn } from './terminal-key-turn.mjs'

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
