// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('native window policy requires every identity, focus and editor check', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mac-window-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const output = join(dir, 'policy')
  const source = fileURLToPath(new URL('mac-window.test.cc', import.meta.url))
  const build = spawnSync(
    process.env.CXX ?? 'c++',
    ['-std=c++17', '-Wall', '-Wextra', '-Werror', source, '-o', output],
    { encoding: 'utf8' },
  )
  assert.ifError(build.error)
  assert.equal(build.status, 0, build.stderr)
  const run = spawnSync(output, [], { encoding: 'utf8' })
  assert.ifError(run.error)
  assert.equal(run.status, 0, run.stderr)
})

test('adapter checks the live Apple guest and does not request titles, text or input', () => {
  const source = readFileSync(new URL('mac-window.mm', import.meta.url), 'utf8')
  assert.match(source, /SecCodeCopyGuestWithAttributes/)
  assert.match(source, /anchor apple and identifier \\"com\.apple\.TextEdit\\"/)
  assert.match(source, /SecCodeCheckValidity/)
  assert.doesNotMatch(
    source,
    /kCGWindowName|kAXTitle|kAXSelectedText|AXUIElementPerformAction|CGEvent/,
  )
  const reads = source.split('\n').filter((line) => line.includes('kAXValueAttribute'))
  assert.equal(reads.length, 1)
  assert.match(reads[0], /AXUIElementIsAttributeSettable/)
})
