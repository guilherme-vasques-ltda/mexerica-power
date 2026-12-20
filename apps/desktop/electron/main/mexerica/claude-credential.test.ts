// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isClaudeCodeSignIn } from './claude-credential.ts'

test('identifies a Claude Code sign-in by its prefix after trimming spaces', () => {
  const signIn = ['sk', 'ant', 'oat01', 'fixture'].join('-')

  assert.equal(isClaudeCodeSignIn(signIn), true)
  assert.equal(isClaudeCodeSignIn(` \t${signIn} \n`), true)
  assert.equal(isClaudeCodeSignIn(['sk', 'ant', 'api03', 'fixture'].join('-')), false)
  assert.equal(isClaudeCodeSignIn(''), false)
  assert.equal(isClaudeCodeSignIn(' \t '), false)
  assert.equal(isClaudeCodeSignIn(`prefix-${signIn}`), false)
})
