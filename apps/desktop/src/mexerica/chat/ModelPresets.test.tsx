import assert from 'node:assert/strict'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ModelControl } from '../../components/agent/panel/ModelSelector'
import type { SessionConfigPick, SessionConfigState } from '../../api/session-config-types'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

let user = 'one'
let unavailable = false
const original: SessionConfigState = {
  status: 'ready',
  options: [
    {
      kind: 'model',
      id: 'model',
      name: 'Model',
      currentValue: 'sol',
      options: [
        { value: 'sol', name: 'Sol' },
        { value: 'luna', name: 'Luna' },
      ],
    },
    {
      kind: 'effort',
      id: 'effort',
      name: 'Effort',
      currentValue: 'high',
      options: [{ value: 'high', name: 'High' }],
    },
    {
      kind: 'fast',
      id: 'fast',
      name: 'Speed',
      currentValue: 'on',
      options: [
        { value: 'on', name: 'Fast' },
        { value: 'off', name: 'Normal' },
      ],
    },
  ],
}

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: user }) }))
mock.module('../../components/ui/toast', () => ({ toast: { error: mock(), apiError: mock() } }))
Object.assign(dom, {
  api: {
    atlasGetRuntimeModelConfig: async () =>
      unavailable ? { ...original, options: original.options.slice(0, 2) } : original,
  },
})
const { createRoot } = await import('react-dom/client')
const { ModelPresets } = await import('./ModelPresets')
const { presetKey } = await import('./presetChoices')
const { presetPreference } = await import('./presetPreference')

test('save, rename, reopen in another chat, preview, apply, reject unsupported speed, delete and switch off', async () => {
  const el = document.createElement('div')

  document.body.append(el)
  el.dir = 'rtl'
  const root = createRoot(el)
  const applied: SessionConfigPick[] = []
  const control: ModelControl = {
    data: original,
    teamId: 'team',
    runtimeId: 'computer',
    loading: false,
    slow: false,
    saving: false,
    open: true,
    setOpen: mock(),
    select: mock(),
    refresh: mock(),
    selectPreset: async (pick) => {
      applied.push(pick)

      return true
    },
  }
  const render = (data: SessionConfigState, key = 'first') =>
    act(() =>
      root.render(
        <ModelPresets key={key} control={{ ...control, data }} blocked={false}>
          ordinary picker
        </ModelPresets>,
      ),
    )
  const button = (label: string) => {
    const found = [...el.querySelectorAll('button')].find((b) => b.textContent === label)

    assert.ok(found, label + ' not found in ' + el.textContent)

    return found
  }
  const click = (label: string) =>
    act(async () => {
      button(label).click()
      await Promise.resolve()
    })
  const type = (text: string) =>
    act(() => {
      const input = el.querySelector('input')!

      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    })

  await render(original)
  await click('Saved model settings')
  assert.match(el.textContent!, /Sol · High · Fast/)
  await click('Save current settings')
  await type('Review')
  await click('Save')
  assert.ok(button('Review'))
  await click('Rename')
  await type('Careful')
  await click('Save')
  assert.ok(button('Careful'))
  user = 'two'
  await render(original)
  assert.doesNotMatch(el.textContent!, /Careful/)
  user = 'one'
  const other = { ...original, options: [{ ...original.options[0], currentValue: 'luna' }] }

  await render(other, 'second')
  await click('Saved model settings')
  await click('Careful')
  assert.equal(applied.length, 0)
  assert.match(el.textContent!, /Sol · High · Fast/)
  await click('Apply')
  assert.deepEqual(applied, [{ model: 'sol', effort: 'high', fast: 'on' }])
  unavailable = true
  await render(other, 'third')
  await click('Saved model settings')
  await click('Careful')
  assert.match(el.textContent!, /Not available/)
  assert.ok(button('Apply').disabled)
  await click('Delete')
  await click('Delete')
  assert.doesNotMatch(el.textContent!, /Careful/)
  await act(() => presetPreference.set(false))
  assert.equal(el.textContent, 'ordinary picker')
  await act(() => root.unmount())
})

test('a refused preset keeps the confirmed current settings visible even if one choice is unknown', async () => {
  const el = document.createElement('div')
  const root = createRoot(el)
  const key = presetKey('partial', 'team', 'computer')
  const setOpen = mock()
  const before = {
    ...original,
    options: [
      { ...original.options[0], currentValue: 'luna' },
      original.options[1],
      { ...original.options[2], currentValue: 'off' },
    ],
  }
  const partial = {
    ...before,
    options: [
      original.options[0],
      { ...original.options[1], currentValue: 'default' },
      before.options[2],
    ],
  }
  const control: ModelControl = {
    data: before,
    teamId: 'team',
    runtimeId: 'computer',
    loading: false,
    slow: false,
    saving: false,
    open: true,
    setOpen,
    select: mock(),
    refresh: mock(),
    selectPreset: async () => {
      render(partial)

      return false
    },
  }
  const render = (data: SessionConfigState) =>
    root.render(
      <ModelPresets control={{ ...control, data }} blocked={false}>
        ordinary picker
      </ModelPresets>,
    )
  const click = (label: string) =>
    act(async () => {
      const button = [...el.querySelectorAll('button')].find((b) => b.textContent === label)

      assert.ok(button && !button.disabled, label)
      button.click()
    })

  user = 'partial'
  unavailable = false
  presetPreference.set(true)
  localStorage.setItem(
    key,
    JSON.stringify([{ name: 'Review', pick: { model: 'sol', effort: 'high', fast: 'on' } }]),
  )
  document.body.append(el)

  try {
    await act(() => render(before))
    await click('Saved model settings')
    await click('Review')
    await click('Apply')

    assert.equal(setOpen.mock.calls.length, 0)
    const statuses = [...el.querySelectorAll('[role="status"]')].map((row) => row.textContent)

    assert.ok(statuses.includes('Current · Sol · Normal'), el.textContent!)
  } finally {
    await act(() => root.unmount())
    presetPreference.set(false)
    localStorage.removeItem(key)
    el.remove()
  }
})
