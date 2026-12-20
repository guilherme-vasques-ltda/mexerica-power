import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { SessionConfigOption } from '../../api/session-config-types.ts'

type Effect = () => (() => void) | undefined
type KeyEvent = {
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  code: string
  key: string
  isComposing: boolean
  defaultPrevented: boolean
  target: EventTarget | null
  preventDefault(): void
}

let cursor = 0
const effectDeps: (unknown[] | undefined)[] = []
const effectCleanups: ((() => void) | undefined)[] = []
const refs: { current: unknown }[] = []
const memoDeps: (unknown[] | undefined)[] = []
const memoValues: unknown[] = []

mock.module('react', {
  namedExports: {
    useEffect(effect: Effect, deps?: unknown[]) {
      const index = cursor++
      const previous = effectDeps[index]
      const changed =
        !deps || !previous || deps.some((value, at) => !Object.is(value, previous[at]))

      if (!changed) return
      effectCleanups[index]?.()
      effectDeps[index] = deps
      const cleanup = effect()

      effectCleanups[index] = typeof cleanup === 'function' ? cleanup : undefined
    },
    useMemo<T>(fn: () => T, deps: unknown[]): T {
      const index = cursor++
      const previous = memoDeps[index]
      const changed = !previous || deps.some((value, at) => !Object.is(value, previous[at]))

      if (changed) {
        memoValues[index] = fn()
        memoDeps[index] = deps
      }

      return memoValues[index] as T
    },
    useRef<T>(initial: T) {
      const index = cursor++

      if (!(index in refs)) refs[index] = { current: initial }

      return refs[index] as { current: T }
    },
    useSyncExternalStore<T>(_subscribe: unknown, getSnapshot: () => T): T {
      return getSnapshot()
    },
  },
})
mock.module('../../components/agent/panel/modelSelectorParts.ts', {
  namedExports: { ownsShortcut: () => true },
})
mock.module('../../components/ui/toast.ts', {
  namedExports: { toast: { info: () => 'toast-id' }, toastManager: { close: () => 0 } },
})
mock.module('../a11y/announce.ts', { namedExports: { announce: () => 0 } })
mock.module('../../i18n/index.ts', { namedExports: { t: (text: string) => text } })

const listeners: ((event: KeyEvent) => void)[] = []

Object.assign(globalThis, {
  window: {
    addEventListener(type: string, listener: (event: KeyEvent) => void) {
      if (type === 'keydown') listeners.push(listener)
    },
    removeEventListener(type: string, listener: (event: KeyEvent) => void) {
      if (type !== 'keydown') return
      const at = listeners.indexOf(listener)

      if (at >= 0) listeners.splice(at, 1)
    },
  },
  localStorage: { getItem: () => null, setItem: () => 0 },
})

const { useEffortStepShortcut } = await import('./useEffortStepShortcut.ts')

const option: SessionConfigOption = {
  id: 'effort',
  name: 'Effort',
  kind: 'effort',
  currentValue: 'low',
  options: [
    { value: 'low', name: 'Low' },
    { value: 'medium', name: 'Medium' },
    { value: 'high', name: 'High' },
  ],
}

function keyDown(code: string): KeyEvent {
  return {
    altKey: true,
    ctrlKey: false,
    metaKey: false,
    shiftKey: true,
    code,
    key: code === 'Period' ? '.' : ',',
    isComposing: false,
    defaultPrevented: false,
    target: null,
    preventDefault() {
      this.defaultPrevented = true
    },
  }
}

test('a scheduled step commits through the select from the key press, not a later one', (t) => {
  cursor = 0
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const chipRef = { current: { isConnected: true } as HTMLElement }
  const before: [string, string][] = []
  const after: [string, string][] = []
  const props = (select: (configId: string, value: string) => void) => ({
    enabled: true,
    chipRef,
    effort: option,
    blocked: false,
    select,
  })

  useEffortStepShortcut(props((configId, value) => before.push([configId, value])))
  const event = keyDown('Period')

  for (const listener of listeners) listener(event)
  assert.equal(event.defaultPrevented, true)
  // The session swaps before the debounce fires; the key press keeps its own select.
  useEffortStepShortcut(props((configId, value) => after.push([configId, value])))
  t.mock.timers.tick(350)
  assert.deepEqual(before, [['effort', 'medium']])
  assert.deepEqual(after, [])
})
