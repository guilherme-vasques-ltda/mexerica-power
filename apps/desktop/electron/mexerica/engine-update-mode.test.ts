import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'

import { engineMode } from './engine-update-mode.ts'

const env = { HOME: '/home/ana' }
const own = (name: string) => path.join('/home/ana', '.local', 'bin', name)

test('engines with their own update command run it', () => {
  for (const provider of ['claude-code', 'codex', 'opencode', 'grok', 'codebuddy'] as const)
    assert.equal(engineMode(provider, '/opt/homebrew/bin/x', env, 'darwin'), 'self')
})

test('a npm engine without one is reinstalled only where the app put it', () => {
  assert.equal(engineMode('dsh', own('dsh'), env, 'linux'), 'reinstall')
  assert.equal(engineMode('pi', own('pi'), env, 'darwin'), 'reinstall')
  assert.equal(engineMode('dsh', '/usr/local/bin/dsh', env, 'linux'), 'manual')
  assert.equal(engineMode('dsh', own('dsh'), env, 'win32'), 'manual')
})

test("a desktop app's copy and engines with no command are left alone", () => {
  assert.equal(
    engineMode('claude-code', '/Applications/Claude.app/Contents/Resources/claude', env, 'darwin'),
    'manual',
  )
  for (const provider of ['antigravity', 'hermes', 'cursor'] as const)
    assert.equal(engineMode(provider, own(provider), env, 'darwin'), 'manual')
})
