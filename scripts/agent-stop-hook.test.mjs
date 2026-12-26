// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

/** A throwaway checkout with the real hook and a formatter that passes or fails on demand. */
function checkout(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'stop-hook-'))
  const write = (file, text, mode) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text, { mode })
  }

  t.after(() => rmSync(root, { recursive: true, force: true }))

  for (const name of ['check-changed.mjs', 'check-changed', 'agent-hooks']) {
    cpSync(path.join(import.meta.dirname, name), path.join(root, 'scripts', name), {
      recursive: true,
    })
  }
  write('.gitignore', 'node_modules\nscripts\n')
  execFileSync('git', ['init', '--quiet'], { cwd: root })

  const hook = (input, ...args) => {
    const file = path.join(root, 'scripts/agent-hooks/before-stop.mjs')
    const { stdout } = spawnSync('node', [file, ...args], {
      input: JSON.stringify({ session_id: 's1', ...input }),
      encoding: 'utf8',
    })

    return stdout ? JSON.parse(stdout) : null
  }

  return {
    write,
    hook,
    formatter: (code) =>
      write('node_modules/.bin/prettier', `#!/bin/sh\necho checked\nexit ${code}\n`, 0o755),
  }
}

test('a session that changed nothing stops, even over a tree that would fail', (t) => {
  const { write, hook, formatter } = checkout(t)

  formatter(1)
  write('notes.md', 'work that was already here')
  hook({}, '--start')
  assert.equal(hook({}), null)
})

test('a failing change is sent back, at most twice in one turn, and again in the next', (t) => {
  const { write, hook, formatter } = checkout(t)

  formatter(1)
  hook({}, '--start')
  write('notes.md', 'x')
  assert.equal(hook({}).decision, 'block')
  assert.equal(hook({ stop_hook_active: true }), null, 'nothing changed since it was sent back')
  write('notes.md', 'y')
  assert.match(hook({ stop_hook_active: true }).reason, /FAIL {2}format/u)
  write('notes.md', 'z')
  assert.equal(hook({ stop_hook_active: true }), null)
  assert.equal(hook({}).decision, 'block')
})

test('a change that passes, or whose tools are not installed, stops', (t) => {
  const { write, hook, formatter } = checkout(t)

  hook({}, '--start')
  write('notes.md', 'x')
  assert.equal(hook({}), null)
  formatter(0)
  write('notes.md', 'y')
  assert.equal(hook({}), null)
})
