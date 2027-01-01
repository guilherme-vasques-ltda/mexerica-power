// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { focusReader, sharedLook } from './surface-look.ts'
import type { Sample } from './surface-look.ts'

test('on Windows only the looks of one uninterrupted run share a sample', async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  const on = (value: string) => Object.defineProperty(process, 'platform', { ...platform, value })
  let reads = 0
  let hidden = false
  const read = () => {
    reads++

    return hidden ? null : ({ windowId: reads } as Sample)
  }

  t.after(() => Object.defineProperty(process, 'platform', platform))
  on('win32')
  const look = sharedLook('', read)

  assert.equal(look()?.windowId, 1)
  assert.equal(look()?.windowId, 1)
  assert.equal(look({ appPid: 2, windowId: 3 })?.windowId, 2)
  await Promise.resolve()
  assert.equal(look()?.windowId, 3)
  await Promise.resolve()
  hidden = true
  assert.equal(look(), null)
  hidden = false
  assert.equal(look()?.windowId, 5)

  on('darwin')
  const mac = sharedLook('', read)

  assert.equal(mac()?.windowId, 6)
  assert.equal(mac()?.windowId, 7)
})

test(
  'a helper that is slow to say where the cursor is still gets its answer read',
  { skip: process.platform === 'win32' },
  (t) => {
    const folder = mkdtempSync(join(tmpdir(), 'skyberga-focus-'))
    const helper = (name: string, seconds: string) => {
      const path = join(folder, name)
      const said = JSON.stringify({ focus: 'control', role: 'AXTextField', label: 'Search' })

      writeFileSync(path, `#!/bin/sh\nsleep ${seconds}\necho '${said}'\n`, { mode: 0o700 })

      return focusReader(path)({ appPid: 2, windowId: 3 })
    }

    t.after(() => rmSync(folder, { recursive: true }))
    assert.equal(helper('slow', '0.35')?.label, 'Search')
    assert.equal(helper('stuck', '3'), null)
  },
)
