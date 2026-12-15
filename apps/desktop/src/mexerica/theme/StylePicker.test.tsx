// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ThemeContextValue } from '../../hooks/useTheme'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const toasts: string[] = []

mock.module('../../components/ui/toast', () => ({
  toast: { error: (title: string) => void toasts.push(title) },
}))

const { ThemeContext } = await import('../../hooks/useTheme')
const { StylePicker } = await import('./StylePicker')
const { createRoot } = await import('react-dom/client')

async function render(theme: Partial<ThemeContextValue> = {}) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const value: ThemeContextValue = {
    preference: 'system',
    resolved: 'dark',
    setPreference: () => undefined,
    ...theme,
  }

  await act(() =>
    root.render(createElement(ThemeContext.Provider, { value }, createElement(StylePicker))),
  )

  return { container, unmount: () => act(() => root.unmount()) }
}

const radios = (container: { querySelectorAll: (s: string) => ArrayLike<unknown> }) => [
  ...(Array.from(container.querySelectorAll('[role="radio"]')) as HTMLElement[]),
]

function reset() {
  dom.localStorage.clear()
  dom.document.documentElement.removeAttribute('data-mexerica-style')
  toasts.length = 0
}

test('a person who never chose a style sees Mexerica selected and nothing applied', async () => {
  reset()
  const view = await render()

  try {
    const group = view.container.querySelector('[role="radiogroup"]')
    const labelId = group?.getAttribute('aria-labelledby') ?? ''

    assert.equal(view.container.querySelector(`#${labelId}`)?.textContent, 'Style')
    assert.deepEqual(
      radios(view.container).map((r) => [r.textContent, r.getAttribute('aria-checked')]),
      [
        ['MexericaIn use', 'true'],
        ['Classic', 'false'],
      ],
    )
    assert.equal(dom.document.documentElement.getAttribute('data-mexerica-style'), null)
    assert.equal(view.container.textContent?.includes('Porcelain'), false)
  } finally {
    await view.unmount()
  }
})

test('Classic applies on click, is kept, and names the result of each mode', async () => {
  reset()
  const view = await render({ preference: 'system', resolved: 'dark' })

  try {
    await act(async () => {
      radios(view.container)[1].click()
      await Promise.resolve()
    })
    assert.equal(dom.document.documentElement.getAttribute('data-mexerica-style'), 'classic')
    assert.equal(dom.localStorage.getItem('mexerica.style'), 'classic')
    assert.equal(radios(view.container)[1].getAttribute('aria-checked'), 'true')
    assert.ok(view.container.textContent?.includes('Light uses Porcelain. Dark uses Graphite.'))
    assert.ok(view.container.textContent?.includes('Following the system: Graphite now.'))

    await act(async () => {
      radios(view.container)[0].click()
      await Promise.resolve()
    })
    assert.equal(dom.document.documentElement.getAttribute('data-mexerica-style'), null)
    assert.equal(dom.localStorage.getItem('mexerica.style'), null)
  } finally {
    await view.unmount()
  }
})

test('a fixed mode does not mention the system', async () => {
  reset()
  dom.localStorage.setItem('mexerica.style', 'classic')
  const view = await render({ preference: 'light', resolved: 'light' })

  try {
    assert.ok(view.container.textContent?.includes('Light uses Porcelain.'))
    assert.equal(view.container.textContent?.includes('Following the system'), false)
  } finally {
    await view.unmount()
  }
})

test('arrow keys move the choice, as in any radio group', async () => {
  reset()
  const view = await render()

  try {
    const [first] = radios(view.container)

    first.focus()
    await act(async () => {
      first.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }) as unknown as Event,
      )
      await Promise.resolve()
    })
    assert.equal(radios(view.container)[1].getAttribute('aria-checked'), 'true')
    assert.equal(dom.document.documentElement.getAttribute('data-mexerica-style'), 'classic')
  } finally {
    await view.unmount()
  }
})

test('a storage that refuses the choice still applies it and says so once', async () => {
  reset()
  const original = globalThis.localStorage
  const refuse = () => {
    throw new Error('blocked')
  }

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: { getItem: () => null, setItem: refuse, removeItem: refuse },
  })
  const view = await render()

  try {
    await act(async () => {
      radios(view.container)[1].click()
      await Promise.resolve()
    })
    assert.equal(dom.document.documentElement.getAttribute('data-mexerica-style'), 'classic')
    assert.deepEqual(toasts, ['Could not save the style on this device'])
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: original,
    })
    await view.unmount()
  }
})
