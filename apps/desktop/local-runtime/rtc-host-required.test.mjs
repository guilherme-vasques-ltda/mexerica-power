import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { buildRtcHost } from './prepare.mjs'

test('without Go, only a build with --require stops for the missing rtc-host', (t) => {
  const out = mkdtempSync(join(tmpdir(), 'rtc-host-'))
  const path = process.env.PATH

  t.after(() => {
    process.env.PATH = path
    rmSync(out, { recursive: true, force: true })
  })
  process.env.PATH = out
  t.mock.method(console, 'warn', () => {})

  assert.throws(() => buildRtcHost(out, 'arm64', true), /No rtc-host for the Mac: install a Go/)
  assert.doesNotThrow(() => buildRtcHost(out, 'arm64', false))
  assert.equal(console.warn.mock.callCount(), 1)
  assert.deepEqual(readdirSync(out), [])
})
