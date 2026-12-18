import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { screenPermission } from './screen-permission-probe.ts'

test(
  'recheck uses the known IPC mode and older helpers fail closed',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'screen-permission-probe-'))

    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const binary = join(dir, 'helper')
    const reply = (body: string) =>
      writeFileSync(
        binary,
        `#!/usr/bin/env node
if (process.argv[2] !== '--pid-input') process.exit(64)
// Like mac-screen-host: one request line, and a stdin closed before the reply is a cancel.
let input = ''
let closed = false
process.stdin.on('end', () => closed = true)
process.stdin.on('data', chunk => {
  input += chunk
  if (!input.includes('\\n')) return
  setTimeout(() => {
    const call = JSON.parse(input)
    const result = closed ? { version: 1, id: call.id, ok: false, code: 'CANCELLED' } : ${body}
    console.log(JSON.stringify(result))
    process.exit(0)
  }, 100)
})
`,
        { mode: 0o700 },
      )

    reply(`{ version: 1, id: call.id, ok: call.operation === 'requestScreenPermission' }`)
    assert.equal(await screenPermission(binary, false), false)
    assert.equal(await screenPermission(binary, true), true)
    reply(`{ version: 1, id: call.id, ok: true }`)
    assert.equal(await screenPermission(binary, false), true)
    reply(`{ version: 1, id: call.id, ok: false, code: 'INVALID_PID' }`)
    assert.equal(await screenPermission(binary, false), false)
    reply(`{ version: 1, id: 'other', ok: true }`)
    assert.equal(await screenPermission(binary, true), false)
  },
)
