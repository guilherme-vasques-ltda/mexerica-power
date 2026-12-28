// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sharedLook } from './surface-look.ts'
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
