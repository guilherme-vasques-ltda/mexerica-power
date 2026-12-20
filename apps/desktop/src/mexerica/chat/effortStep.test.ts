import assert from 'node:assert/strict'
import test from 'node:test'

import type { SessionConfigOption } from '../../api/session-config-types'

const store = new Map<string, string>()

Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  },
})

const { effortCommit } = await import('../../components/agent/panel/effortCommit.ts')
const {
  EFFORT_SHORTCUTS_KEY,
  readEffortShortcutsEnabled,
  resetEffortShortcutsForTest,
  setEffortShortcutsEnabled,
} = await import('./effortShortcutPref.ts')
const { effortStepCombos, effortStepDirection, steppedEffort } = await import('./effortStep.ts')

type StepEventInput = {
  ctrlKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
  metaKey?: boolean
  isComposing?: boolean
  defaultPrevented?: boolean
  code?: string
  key?: string
  target?: EventTarget | null
}

function keyEvent(overrides: StepEventInput = {}) {
  return {
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    code: 'Comma',
    key: ',',
    isComposing: false,
    defaultPrevented: false,
    target: null,
    ...overrides,
  }
}

const effort = (
  currentValue: string,
  values: string[],
  fallback?: string,
): SessionConfigOption => ({
  id: 'effort',
  name: 'Effort',
  kind: 'effort',
  currentValue,
  options: [
    ...(fallback ? [{ value: 'default', name: 'Default', description: fallback }] : []),
    ...values.map((value) => ({ value, name: value })),
  ],
})

test('macOS uses Ctrl+Shift+, and Ctrl+Shift+. without extra modifiers', () => {
  assert.equal(effortStepDirection(keyEvent({ ctrlKey: true, shiftKey: true }), true), -1)
  assert.equal(
    effortStepDirection(
      keyEvent({ ctrlKey: true, shiftKey: true, code: 'Period', key: '.' }),
      true,
    ),
    1,
  )
  assert.equal(
    effortStepDirection(keyEvent({ ctrlKey: true, shiftKey: true, metaKey: true }), true),
    null,
  )
  assert.equal(
    effortStepDirection(keyEvent({ ctrlKey: true, shiftKey: true, altKey: true }), true),
    null,
  )
  assert.equal(effortStepDirection(keyEvent({ altKey: true, shiftKey: true }), true), null)
})

test('Windows and Linux use Alt+Shift, never Ctrl+Shift+comma (Team settings)', () => {
  assert.equal(effortStepDirection(keyEvent({ altKey: true, shiftKey: true }), false), -1)
  assert.equal(
    effortStepDirection(
      keyEvent({ altKey: true, shiftKey: true, code: 'Period', key: '.' }),
      false,
    ),
    1,
  )
  assert.equal(effortStepDirection(keyEvent({ ctrlKey: true, shiftKey: true }), false), null)
  assert.equal(
    effortStepDirection(keyEvent({ altKey: true, shiftKey: true, ctrlKey: true }), false),
    null,
  )
  assert.equal(
    effortStepDirection(keyEvent({ altKey: true, shiftKey: true, metaKey: true }), false),
    null,
  )
  assert.equal(effortStepDirection(keyEvent({ ctrlKey: true, shiftKey: true }), true), -1)
})

test('ignores composing, prevented keys and keys inside overlays', () => {
  const mac = { ctrlKey: true, shiftKey: true }
  const overlay = {
    closest: (selector: string) => (selector.includes('[role="dialog"]') ? {} : null),
  } as unknown as EventTarget

  assert.equal(effortStepDirection(keyEvent({ ...mac, isComposing: true }), true), null)
  assert.equal(effortStepDirection(keyEvent({ ...mac, defaultPrevented: true }), true), null)
  assert.equal(effortStepDirection(keyEvent({ ...mac, target: overlay }), true), null)
  assert.equal(effortStepDirection(keyEvent(mac), true), -1)
})

test('matches by physical key, so AZERTY layouts work', () => {
  const azertyComma = keyEvent({ altKey: true, shiftKey: true, key: ';', code: 'Comma' })
  const azertyPeriod = keyEvent({ altKey: true, shiftKey: true, key: ':', code: 'Period' })

  assert.equal(effortStepDirection(azertyComma, false), -1)
  assert.equal(effortStepDirection(azertyPeriod, false), 1)
  assert.equal(effortStepDirection(keyEvent({ altKey: true, shiftKey: true, key: ',' }), false), -1)
})

test('combo labels follow the platform', () => {
  assert.deepEqual(effortStepCombos(true), ['ctrl+shift+,', 'ctrl+shift+.'])
  assert.deepEqual(effortStepCombos(false), ['alt+shift+,', 'alt+shift+.'])
})

test('stepped effort clamps at both ends and handles missing options', () => {
  const option = effort('low', ['low', 'medium', 'high'])

  assert.equal(steppedEffort(option, undefined, -1), undefined)
  assert.equal(steppedEffort(option, undefined, 1), 'medium')
  assert.equal(steppedEffort(effort('high', ['low', 'medium', 'high']), undefined, 1), undefined)
  assert.equal(steppedEffort(effort('high', ['low', 'medium', 'high']), undefined, -1), 'medium')
  assert.equal(steppedEffort(undefined, undefined, 1), undefined)
  assert.equal(steppedEffort(effort('low', []), undefined, 1), undefined)
  assert.equal(steppedEffort(effort('low', ['low']), undefined, 1), undefined)
})

test('a default effort resolves to the level it names before stepping', () => {
  const option = effort('default', ['low', 'medium', 'high', 'xhigh'], 'high')

  assert.equal(steppedEffort(option, undefined, 1), 'xhigh')
  assert.equal(steppedEffort(option, undefined, -1), 'medium')
})

test('an effort with no current row steps to the lowest or highest level', () => {
  const option = effort('default', ['low', 'medium', 'high'])

  assert.equal(steppedEffort(option, undefined, -1), 'low')
  assert.equal(steppedEffort(option, undefined, 1), 'high')
})

test('a pending value is the starting point for the next step', () => {
  const option = effort('low', ['low', 'medium', 'high'])

  assert.equal(steppedEffort(option, 'medium', 1), 'high')
  assert.equal(steppedEffort(option, 'high', 1), undefined)
  assert.equal(steppedEffort(option, 'unknown', 1), 'medium')
})

test('rapid steps coalesce into one select call through effortCommit', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const option = effort('low', ['low', 'medium', 'high', 'xhigh'])
  const commit = effortCommit()
  const calls: [string, string][] = []
  let pending: string | undefined

  const press = (step: -1 | 1) => {
    const next = steppedEffort(option, pending, step)

    if (next === undefined) return
    pending = next
    commit.schedule(() => {
      pending = undefined
      calls.push([option.id, next])
    })
  }

  press(1)
  t.mock.timers.tick(100)
  press(1)
  t.mock.timers.tick(100)
  press(1)
  t.mock.timers.tick(349)
  assert.deepEqual(calls, [])
  t.mock.timers.tick(1)
  assert.deepEqual(calls, [['effort', 'xhigh']])
})

test('effort shortcuts are on by default and only the stored 0 turns them off', () => {
  store.clear()
  resetEffortShortcutsForTest()
  assert.equal(readEffortShortcutsEnabled(), true)

  store.set(EFFORT_SHORTCUTS_KEY, '0')
  resetEffortShortcutsForTest()
  assert.equal(readEffortShortcutsEnabled(), false)

  setEffortShortcutsEnabled(true)
  resetEffortShortcutsForTest()
  assert.equal(store.get(EFFORT_SHORTCUTS_KEY), '1')
  assert.equal(readEffortShortcutsEnabled(), true)
})

test('storage failures keep the shortcuts on', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    },
  })
  resetEffortShortcutsForTest()
  assert.equal(readEffortShortcutsEnabled(), true)
  setEffortShortcutsEnabled(false)
  assert.equal(readEffortShortcutsEnabled(), false)

  if (original) Object.defineProperty(globalThis, 'localStorage', original)
})
