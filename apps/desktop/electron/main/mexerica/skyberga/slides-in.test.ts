import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

test('macOS moves the bar in and out, and a bar it cannot move still comes and goes', async (t) => {
  const seen: string[] = []
  const warned = t.mock.method(console, 'warn', () => {})
  const by = (name: string) => (handle: Buffer) => {
    if (handle.length === 0) throw new TypeError('Expected a native window handle')
    seen.push(name)
  }

  mock.module('../../sidebar-gestures.ts', {
    namedExports: {
      loadNativeGestures: () => ({ slideIn: by('slides'), fadeOut: by('fades') }),
    },
  })
  const { fadesOut, slidesIn } = await import('./slides-in.ts')
  const real = process.platform
  const on = (value: string) => Object.defineProperty(process, 'platform', { value })
  const bar = (handle = Buffer.alloc(8, 1), gone = false) => ({
    getNativeWindowHandle: () => handle,
    isDestroyed: () => gone,
    destroy: () => void seen.push('gone'),
  })
  const comesAndGoes = (win: ReturnType<typeof bar>) => {
    slidesIn({ win, show: () => void seen.push('shown') })
    fadesOut(win)

    return seen.splice(0)
  }

  t.after(() => on(real))
  on('win32')
  assert.deepEqual(comesAndGoes(bar()), ['shown', 'gone'], 'only the Mac moves it')
  on('darwin')
  assert.deepEqual(comesAndGoes(bar()), ['slides', 'shown', 'fades', 'gone'])
  assert.equal(warned.mock.callCount(), 0)
  assert.deepEqual(comesAndGoes(bar(Buffer.alloc(0))), ['shown', 'gone'])
  assert.equal(warned.mock.callCount(), 2)
  fadesOut(undefined)
  fadesOut(bar(undefined, true))
  assert.deepEqual(seen, [], 'a window that is gone is left alone')
})
