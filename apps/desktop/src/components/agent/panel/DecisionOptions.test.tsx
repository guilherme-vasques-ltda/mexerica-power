import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import postcss from 'postcss'
import { act, createElement } from 'react'
import tailwindcss from 'tailwindcss'

import tailwindConfig from '../../../../tailwind.config.js'

const { DecisionOptions } = await import('./DecisionOptions')

const LONG =
  "A private GitHub repo, as a simple markdown or CSV file (recommended: you already have GitHub, it's free and has full history)"

/** The stylesheet the app builds for exactly these classes, so the cascade decides as it does there. */
async function stylesFor(html: string) {
  const content = [{ raw: html, extension: 'html' }]
  const { css } = await postcss([tailwindcss({ ...tailwindConfig, content })]).process(
    '@tailwind utilities;',
    { from: undefined },
  )

  return css
}

test('a long option wraps inside its pill, left-aligned, in the stylesheet the app builds', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(() =>
      root.render(
        createElement(DecisionOptions, {
          questions: [
            {
              question: 'Where should I keep the weekly expense log?',
              options: [
                LONG,
                'Notion database',
                'Google Sheet',
                'Inside Nuphos only (memory and a dashboard)',
              ],
              multiSelect: false,
            },
          ],
          disabled: false,
          typeable: true,
          onSubmit: () => null,
        }),
      ),
    )
    const style = dom.document.createElement('style')

    style.textContent = await stylesFor(container.innerHTML)
    dom.document.head.append(style)
    const pills = [...container.querySelectorAll('button')]

    assert.deepEqual(
      pills.map((pill) => {
        const label = pill.querySelector('span:not([aria-hidden])')

        return label?.textContent ?? pill.textContent
      }),
      [
        LONG,
        'Notion database',
        'Google Sheet',
        'Inside Nuphos only (memory and a dashboard)',
        'Other…',
      ],
    )
    // Options 1–4 carry their visible aria-hidden number badge; Other… does not.
    assert.deepEqual(
      pills.map((pill) => pill.querySelector('span[aria-hidden]')?.textContent ?? null),
      ['1', '2', '3', '4', null],
    )
    // Button's own `whitespace-nowrap` comes later in the stylesheet than the pill's
    // `whitespace-normal`, so the pill once kept a long option on one line past the card.
    for (const pill of pills) {
      const label = pill.querySelector('span:not([aria-hidden])')

      assert.ok(label, `${pill.textContent} has its label`)
      assert.equal(dom.getComputedStyle(pill).whiteSpace, 'normal', pill.textContent)
      assert.equal(dom.getComputedStyle(label).whiteSpace, 'normal', pill.textContent)
      assert.equal(dom.getComputedStyle(label).textAlign, 'left', pill.textContent)
    }
  } finally {
    await act(() => root.unmount())
    for (const [key, descriptor] of originals)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
  }
})

test('ClickRow renders numbered badges for 1..9 only and preserves title and aria-keyshortcuts', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const options = Array.from({ length: 11 }, (_, i) => `Option ${String(i + 1)}`)

  try {
    await act(() =>
      root.render(
        createElement(DecisionOptions, {
          questions: [{ question: 'Pick one', options, multiSelect: false }],
          disabled: false,
          typeable: false,
          keyTitle: (index) => (index < 9 ? `Ctrl+Alt+${String(index + 1)}` : undefined),
          keyAria: (index) => (index < 9 ? `Control+Alt+${String(index + 1)}` : undefined),
          onSubmit: () => null,
        }),
      ),
    )
    const group = container.querySelector('[role="group"]')

    assert.ok(group, 'options render inside role="group"')
    assert.ok(group.className.includes('flex-col'), 'options stack vertically')
    const buttons = [...group.querySelectorAll('button')]

    assert.equal(buttons.length, 11)
    assert.deepEqual(
      buttons.map((b) => b.querySelector('span[aria-hidden]')?.textContent ?? null),
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', null, null],
    )
    assert.equal(buttons[0]?.getAttribute('title'), 'Ctrl+Alt+1')
    assert.equal(buttons[0]?.getAttribute('aria-keyshortcuts'), 'Control+Alt+1')
    assert.equal(buttons[8]?.getAttribute('title'), 'Ctrl+Alt+9')
    assert.equal(buttons[8]?.getAttribute('aria-keyshortcuts'), 'Control+Alt+9')
    assert.equal(buttons[9]?.getAttribute('title'), null)
    assert.equal(buttons[9]?.getAttribute('aria-keyshortcuts'), null)
  } finally {
    await act(() => root.unmount())
    for (const [key, descriptor] of originals)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
  }
})
