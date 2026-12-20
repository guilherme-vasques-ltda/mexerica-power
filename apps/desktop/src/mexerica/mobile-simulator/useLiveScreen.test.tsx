// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, jest, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

import { LIVE_INTERVAL_MS, FOCUS_PAUSE_MS, useLiveScreen } from './useLiveScreen.ts'

type ScreenshotReply = { ok: true; value: Uint8Array<ArrayBuffer> } | { ok: false; error: 'failed' }

let cleanup: (() => Promise<void>) | undefined

afterEach(async () => {
  jest.useRealTimers()
  await cleanup?.()
  cleanup = undefined
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })

  return { promise, resolve }
}

async function mountHook(
  reply: () => Promise<ScreenshotReply>,
  props: { visible?: boolean; enabled?: boolean } = {},
) {
  const dom = new Window()
  let hidden = false

  Object.defineProperty(dom.document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  })
  Object.defineProperty(dom.document, 'hidden', {
    configurable: true,
    get: () => hidden,
  })
  const calls: unknown[] = []
  const errors: string[] = []
  const originalCreate = URL.createObjectURL
  const originalRevoke = URL.revokeObjectURL
  let created = 0
  const revoked: string[] = []

  URL.createObjectURL = () => `blob:frame-${++created}`
  URL.revokeObjectURL = (value: string) => void revoked.push(value)
  ;(dom as unknown as { api: unknown }).api = {
    mobileSimulator: async (channel: string, _teamId: string, input: unknown) => {
      calls.push(input)
      if (channel === 'mobile-simulator:screenshot') return reply()

      return { ok: true, value: true }
    },
  }
  const values = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
    Blob,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  let current: ReturnType<typeof useLiveScreen> | undefined
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  function View() {
    current = useLiveScreen({
      teamId: 'team-1',
      deviceId: 'android:emulator-5554',
      enabled: props.enabled ?? true,
      visible: props.visible ?? true,
      onError: (code) => errors.push(code),
    })

    return null
  }
  const flush = async () => {
    await act(async () => {
      for (let i = 0; i < 6; i++) await Promise.resolve()
    })
  }
  const advance = async (ms: number) => {
    await act(async () => {
      jest.advanceTimersByTime(ms)
    })
    await flush()
  }
  const render = async (next: { visible?: boolean; enabled?: boolean } = {}) => {
    props = { ...props, ...next }
    await act(async () => {
      root.render(createElement(View))
      await Promise.resolve()
    })
  }

  await act(async () => {
    root.render(createElement(View))
    await Promise.resolve()
  })
  await act(async () => {
    await Promise.resolve()
  })

  const unmount = async () => {
    await act(async () => {
      root.unmount()
      await Promise.resolve()
    })
    await dom.happyDOM.close()
    URL.createObjectURL = originalCreate
    URL.revokeObjectURL = originalRevoke
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }

  cleanup = unmount

  const api = {
    window: dom,
    document: dom.document,
    unhide: () => {
      hidden = false
    },
    hide: () => {
      hidden = true
    },
    state: () => current!,
    calls,
    errors,
    revoked,
    render,
    advance,
    flush,
    unmount,
  }

  return api
}

test('keeps one screenshot request in flight and keeps the last frame while the next loads', async () => {
  jest.useFakeTimers()
  const pending: ReturnType<typeof deferred<ScreenshotReply>>[] = []
  const view = await mountHook(() => {
    const pendingReply = deferred<ScreenshotReply>()

    pending.push(pendingReply)

    return pendingReply.promise
  })

  await view.advance(1)
  assert.equal(pending.length, 1)
  assert.equal(view.calls.length, 1)
  await view.advance(1000)
  assert.equal(pending.length, 1)
  pending[0]!.resolve({ ok: true, value: new Uint8Array([137, 80, 78, 71]) })
  await view.flush()
  assert.equal(view.state().url, 'blob:frame-1')
  await view.advance(LIVE_INTERVAL_MS)
  assert.equal(pending.length, 2)
  assert.equal(view.state().url, 'blob:frame-1')
  await view.advance(1000)
  assert.equal(pending.length, 2)
  pending[1]!.resolve({ ok: true, value: new Uint8Array([137, 80, 78, 71]) })
  await view.flush()
  assert.equal(view.state().url, 'blob:frame-2')
  assert.deepEqual(view.revoked, ['blob:frame-1'])
  assert.equal(view.calls.length, 2)
})

test('pauses while hidden or not visible and resumes when visible again', async () => {
  jest.useFakeTimers()
  const view = await mountHook(async () => ({ ok: true, value: new Uint8Array([137, 80, 78, 71]) }))

  await view.advance(1)
  assert.equal(view.calls.length, 1)
  view.hide()
  await act(async () => {
    view.document.dispatchEvent(new view.window.Event('visibilitychange'))
  })
  await view.advance(1000)
  assert.equal(view.calls.length, 1)
  assert.equal(view.state().paused, false)
  view.unhide()
  await act(async () => {
    view.document.dispatchEvent(new view.window.Event('visibilitychange'))
  })
  await view.advance(1)
  assert.equal(view.calls.length, 2)

  await view.render({ visible: false })
  await view.advance(1000)
  assert.equal(view.calls.length, 2)
  await view.render({ visible: true })
  await view.advance(1)
  assert.equal(view.calls.length, 3)
})

test('pauses after 30 seconds without focus, offers Resume, and resumes on focus', async () => {
  jest.useFakeTimers()
  const view = await mountHook(async () => ({ ok: true, value: new Uint8Array([137, 80, 78, 71]) }))

  await view.advance(1)
  assert.equal(view.calls.length, 1)
  await act(async () => {
    view.window.dispatchEvent(new view.window.Event('blur'))
  })
  await view.advance(FOCUS_PAUSE_MS - 1)
  assert.equal(view.state().paused, false)
  await view.advance(1)
  assert.equal(view.state().paused, true)
  const pausedCalls = view.calls.length

  await view.advance(1000)
  assert.equal(view.calls.length, pausedCalls)
  await act(async () => {
    view.state().resume()
  })
  await view.advance(1)
  assert.equal(view.state().paused, false)
  assert.equal(view.calls.length, pausedCalls + 1)

  await act(async () => {
    view.window.dispatchEvent(new view.window.Event('blur'))
  })
  await view.advance(FOCUS_PAUSE_MS)
  assert.equal(view.state().paused, true)
  const secondPausedCalls = view.calls.length

  await view.advance(1000)
  assert.equal(view.calls.length, secondPausedCalls)
  await act(async () => {
    view.window.dispatchEvent(new view.window.Event('focus'))
  })
  assert.equal(view.state().paused, false)
  await view.advance(1)
  assert.equal(view.calls.length, secondPausedCalls + 1)
})

test('stops after three consecutive failures, reports the error once, and retries', async () => {
  jest.useFakeTimers()
  let ok = false
  const view = await mountHook(async () =>
    ok ? { ok: true, value: new Uint8Array([137, 80, 78, 71]) } : { ok: false, error: 'failed' },
  )

  await view.advance(1)
  await view.advance(LIVE_INTERVAL_MS)
  await view.advance(LIVE_INTERVAL_MS)
  assert.equal(view.calls.length, 3)
  assert.equal(view.state().failed, true)
  assert.deepEqual(view.errors, ['failed'])
  await view.advance(5000)
  assert.equal(view.calls.length, 3)
  ok = true
  await act(async () => {
    view.state().retry()
  })
  await view.advance(1)
  assert.equal(view.calls.length, 4)
  assert.equal(view.state().failed, false)
  assert.equal(view.state().url, 'blob:frame-1')
  assert.deepEqual(view.errors, ['failed'])
})
