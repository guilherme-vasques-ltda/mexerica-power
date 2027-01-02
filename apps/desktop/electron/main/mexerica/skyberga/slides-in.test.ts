import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

test('macOS slides the bar in, and a bar it cannot move still appears', async (t) => {
  const seen: string[] = []
  const warned = t.mock.method(console, 'warn', () => {})

  mock.module('../../sidebar-gestures.ts', {
    namedExports: {
      loadNativeGestures: () => ({
        slideIn: (handle: Buffer) => {
          if (handle.length === 0) throw new TypeError('Expected a native window handle')
          seen.push('slides')
        },
      }),
    },
  })
  const { slidesIn } = await import('./slides-in.ts')
  const real = process.platform
  const appears = (platform: string, handle = Buffer.alloc(8, 1)) => {
    Object.defineProperty(process, 'platform', { value: platform })
    slidesIn({
      win: { getNativeWindowHandle: () => handle },
      show: () => void seen.push('shown'),
    })

    return seen.splice(0)
  }

  t.after(() => Object.defineProperty(process, 'platform', { value: real }))
  assert.deepEqual(appears('win32'), ['shown'], 'only the Mac moves it')
  assert.deepEqual(appears('darwin'), ['slides', 'shown'])
  assert.equal(warned.mock.callCount(), 0)
  assert.deepEqual(appears('darwin', Buffer.alloc(0)), ['shown'])
  assert.equal(warned.mock.callCount(), 1)
})
