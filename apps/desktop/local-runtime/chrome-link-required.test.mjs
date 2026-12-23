import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { buildChromeLink } from './prepare.mjs'

test('without Go, only a build with --require stops for the missing chrome-link', (t) => {
  const out = mkdtempSync(join(tmpdir(), 'chrome-link-'))
  const path = process.env.PATH

  t.after(() => {
    process.env.PATH = path
    rmSync(out, { recursive: true, force: true })
  })
  process.env.PATH = out
  t.mock.method(console, 'warn', () => {})

  assert.throws(() => buildChromeLink(out, 'win32-x64', true), /No chrome-link: install a Go/)
  assert.doesNotThrow(() => buildChromeLink(out, 'win32-x64', false))
  assert.equal(console.warn.mock.callCount(), 1)
  assert.deepEqual(readdirSync(out), [])
})
