// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'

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

const { MexeriquinhaPicker } = await import('./MexeriquinhaPicker')
const { createRoot } = await import('react-dom/client')

async function render(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(node))

  return {
    container,
    rerender: (next: ReactNode) => act(() => root.render(next)),
    unmount: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

const choices = (container: Element) => [...container.querySelectorAll('button[aria-pressed]')]

async function search(container: Element, text: string) {
  const input = container.querySelector('input[aria-label="Search by mascot or role"]')

  assert.ok(input, 'a search field named "Search by mascot or role"')
  await act(() => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('without a search: No role first, then 12 titled categories, 120 choices in all', async () => {
  const view = await render(createElement(MexeriquinhaPicker, { onPick: () => {} }))

  try {
    const { container } = view

    assert.equal(container.querySelectorAll('h3').length, 12)
    assert.equal(choices(container).length, 120)
    assert.match(choices(container)[0]?.textContent ?? '', /No role/)
    // Still faces, lazily loaded from the small file, in fixed boxes.
    const img = choices(container)[1]?.querySelector('img')

    assert.equal(img?.getAttribute('loading'), 'lazy')
    assert.match(img?.getAttribute('src') ?? '', /\/64\/livre-1\.webp$/)
    assert.ok(img?.getAttribute('width'))
    // Nothing picked: nothing pressed.
    assert.equal(container.querySelectorAll('[aria-pressed="true"]').length, 0)
    assert.equal(dom.document.activeElement?.getAttribute('aria-label'), 'Search by mascot or role')
  } finally {
    await view.unmount()
  }
})

test('a search narrows to one list, and says so when nothing matches', async () => {
  const view = await render(createElement(MexeriquinhaPicker, { onPick: () => {} }))

  try {
    const { container } = view

    await search(container, 'dev')
    assert.equal(container.querySelectorAll('h3').length, 0)
    assert.ok(
      choices(container).some((button) => button.textContent?.includes('Codaba')),
      'Codaba is found by its alias',
    )
    assert.ok(!choices(container).some((button) => button.textContent?.includes('No role')))
    // The list is a labelled group, and how many roles a search finds is announced.
    const group = container.querySelector('[role="group"]')

    assert.equal(group?.getAttribute('aria-label'), 'Character')
    const status = () =>
      [...container.querySelectorAll('[role="status"]')].map((n) => n.textContent)

    assert.deepEqual(status(), [`${String(choices(container).length)} mascots`])
    await search(container, 'codaba')
    assert.deepEqual(status(), ['1 mascot'])
    await search(container, 'zzzz')
    assert.equal(choices(container).length, 0)
    assert.deepEqual(status(), ['No mascot matches “zzzz”'])
  } finally {
    await view.unmount()
  }
})

test('the classic mascot is searchable by its localized label without applying a role', async () => {
  const picked: string[] = []
  const view = await render(
    createElement(MexeriquinhaPicker, {
      baseLabel: 'Mascote clássico',
      onPick: (id) => picked.push(id),
    }),
  )

  try {
    await search(view.container, 'CLASSICO')
    const [classic] = choices(view.container)

    assert.ok(classic)
    assert.equal(classic.textContent, 'Mascote clássico')
    assert.deepEqual(picked, [])
    await act(() => classic.click())
    assert.deepEqual(picked, ['base'])
  } finally {
    await view.unmount()
  }
})

test('a click picks the role; the current one is pressed; care roles carry the notice', async () => {
  const picked: string[] = []
  const view = await render(
    createElement(MexeriquinhaPicker, { value: 'codaba', onPick: (id) => picked.push(id) }),
  )

  try {
    const { container } = view
    const pressed = [...container.querySelectorAll('[aria-pressed="true"]')]

    assert.equal(pressed.length, 1)
    assert.match(pressed[0]?.textContent ?? '', /Codaba/)
    await search(container, 'Calma')
    const calmaca = choices(container).find((button) => button.textContent?.includes('Calmaçã'))

    assert.match(calmaca?.textContent ?? '', /Does not replace a professional/)
    await search(container, 'codaba')
    await act(() => (choices(container)[0] as unknown as HTMLButtonElement).click())
    assert.deepEqual(picked, ['codaba'])
  } finally {
    await view.unmount()
  }
})

test('No role is pressed only for base', async () => {
  const view = await render(createElement(MexeriquinhaPicker, { value: 'base', onPick: () => {} }))

  try {
    const pressed = [...view.container.querySelectorAll('[aria-pressed="true"]')]

    assert.equal(pressed.length, 1)
    assert.match(pressed[0]?.textContent ?? '', /No role/)
    await view.rerender(createElement(MexeriquinhaPicker, { value: '07-ada', onPick: () => {} }))
    assert.equal(view.container.querySelectorAll('[aria-pressed="true"]').length, 0)
  } finally {
    await view.unmount()
  }
})

test('arrow keys move between choices, and down from the search reaches the first', async () => {
  const view = await render(createElement(MexeriquinhaPicker, { onPick: () => {} }))

  try {
    const { container } = view
    const input = container.querySelector('input')!
    const key = (target: Element, name: string) =>
      act(() => {
        target.dispatchEvent(new dom.KeyboardEvent('keydown', { key: name, bubbles: true }))
      })

    await key(input, 'ArrowDown')
    assert.equal(dom.document.activeElement, choices(container)[0])
    await key(choices(container)[0]!, 'ArrowRight')
    assert.equal(dom.document.activeElement, choices(container)[1])
    await key(choices(container)[1]!, 'ArrowLeft')
    assert.equal(dom.document.activeElement, choices(container)[0])
    await key(choices(container)[0]!, 'End')
    assert.equal(dom.document.activeElement, choices(container)[119])
  } finally {
    await view.unmount()
  }
})

test('pointing at or focusing a choice previews it; leaving the list puts the choice back', async () => {
  const previews: (string | null)[] = []
  const view = await render(
    createElement(MexeriquinhaPicker, {
      value: 'codaba',
      onPick: () => {},
      onPreview: (art) => previews.push(art),
    }),
  )

  try {
    const { container } = view
    const input = container.querySelector('input')!
    const list = choices(container)[0]!.closest('.overflow-y-auto')!
    const gentileza = choices(container).find((button) =>
      button.textContent?.includes('Gentileza'),
    )!

    await act(() => {
      gentileza.dispatchEvent(new dom.PointerEvent('pointerover', { bubbles: true }))
    })
    assert.deepEqual(previews, ['suporte'])
    await act(() => {
      list.dispatchEvent(
        new dom.PointerEvent('pointerout', { bubbles: true, relatedTarget: dom.document.body }),
      )
    })
    assert.deepEqual(previews, ['suporte', null])

    previews.length = 0
    await act(() => {
      input.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    await act(() => {
      choices(container)[0]!.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
      )
    })
    // No role, then the first role, each previewed as focus reaches it.
    assert.deepEqual(previews, ['base', 'berga'])
    await act(() => input.focus())
    assert.deepEqual(previews, ['base', 'berga', null])
  } finally {
    await view.unmount()
  }
})
