import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

test('the bar tells macOS that a press on it does not bring Mexerica forward', async (t) => {
  const told: Buffer[] = []
  const warned = t.mock.method(console, 'warn', () => {})
  let can = true

  mock.module('../../sidebar-gestures.ts', {
    namedExports: {
      loadNativeGestures: () => ({
        keepOthersActive: (handle: Buffer) => {
          told.push(handle)
          if (handle.length === 0) throw new TypeError('Expected a native window handle')

          return can
        },
      }),
    },
  })
  const { staysBehind } = await import('./stays-behind.ts')
  const real = process.platform
  const on = (value: string) => Object.defineProperty(process, 'platform', { value })
  const handle = Buffer.alloc(8, 1)

  t.after(() => on(real))
  on('win32')
  staysBehind({ getNativeWindowHandle: () => assert.fail('only the Mac has it') })
  on('darwin')
  staysBehind({ getNativeWindowHandle: () => handle })
  assert.deepEqual(told, [handle])
  assert.equal(warned.mock.callCount(), 0)
  can = false
  staysBehind({ getNativeWindowHandle: () => handle })
  staysBehind({ getNativeWindowHandle: () => Buffer.alloc(0) })
  assert.equal(warned.mock.callCount(), 2, 'the bar still opens without it')
})
