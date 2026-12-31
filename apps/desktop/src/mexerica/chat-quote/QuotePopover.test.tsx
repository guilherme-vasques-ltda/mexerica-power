// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { QuoteSelectionTarget } from './contract'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(browser)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { QuotePopover } = await import('./QuotePopover')
const { readSelectionQuote } = await import('./selection')

function mockRect(el: { getBoundingClientRect: unknown }, rect: DOMRect | Record<string, number>) {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
      ...rect,
    }),
  })
}

function selectText(
  startNode: Node,
  startOffset: number,
  endNode: Node,
  endOffset: number,
  rect = { top: 120, bottom: 140, left: 160, width: 120, height: 20 },
) {
  const range = document.createRange()

  range.setStart(startNode, startOffset)
  range.setEnd(endNode, endOffset)
  mockRect(range, { ...rect, right: rect.left + rect.width })

  const sel = window.getSelection()!

  sel.removeAllRanges()
  sel.addRange(range)

  return sel
}

afterEach(() => {
  window.getSelection()?.removeAllRanges()
  document.body.innerHTML = ''
})

describe('readSelectionQuote', () => {
  test('reads selection within one quotable message and rejects cross-message or ignored zones', () => {
    const root = document.createElement('div')

    mockRect(root, { top: 0, bottom: 500, left: 0, right: 800, width: 800, height: 500 })

    root.innerHTML = `
      <div data-quotable-message-id="m1" data-quotable-author="Assistant">
        <button data-quote-ignore="" type="button">Quoted prior message</button>
        <p id="p1">First message body text here</p>
        <div data-quote-ignore=""><span id="act">Copy</span></div>
      </div>
      <div data-quotable-message-id="m2" data-quotable-author="Mei">
        <p id="p2">Second message text</p>
      </div>
    `
    document.body.append(root)

    const p1Text = root.querySelector('#p1')!.firstChild!
    const p2Text = root.querySelector('#p2')!.firstChild!
    const actText = root.querySelector('#act')!.firstChild!
    const btnText = root.querySelector('button')!.firstChild!

    const valid = readSelectionQuote(root, selectText(p1Text, 0, p1Text, 13))

    expect(valid).toEqual({
      messageId: 'm1',
      authorName: 'Assistant',
      text: 'First message',
      fullText: 'First message',
      conclusion: false,
      rect: { top: 120, bottom: 140, left: 160, width: 120, height: 20 },
    })

    // Cross-message selection is rejected.
    expect(readSelectionQuote(root, selectText(p1Text, 0, p2Text, 6))).toBeNull()

    // Selection inside action bar or ReplyQuote button is rejected.
    expect(readSelectionQuote(root, selectText(actText, 0, actText, 4))).toBeNull()
    expect(readSelectionQuote(root, selectText(btnText, 0, btnText, 6))).toBeNull()

    // Selection outside scroll viewport is rejected.
    expect(
      readSelectionQuote(
        root,
        selectText(p1Text, 0, p1Text, 13, {
          top: -80,
          bottom: -50,
          left: 50,
          width: 80,
          height: 30,
        }),
      ),
    ).toBeNull()
  })
})

describe('QuotePopover', () => {
  test('opens in portal on selection, invokes onQuote, clears selection, and respects active/Escape/scroll', async () => {
    const root = document.createElement('div')

    mockRect(root, { top: 0, bottom: 500, left: 0, right: 800, width: 800, height: 500 })
    root.innerHTML = `
      <div data-quotable-message-id="m-42" data-quotable-author="Assistant">
        <p id="target">Selected insight from the reply</p>
      </div>
    `
    const mount = document.createElement('div')

    document.body.append(root, mount)

    const quoted: QuoteSelectionTarget[] = []
    const reactRoot = createRoot(mount)
    const rootRef = { current: root }

    await act(async () => {
      reactRoot.render(
        createElement(QuotePopover, {
          rootRef,
          active: true,
          onQuote: (item) => quoted.push(item),
        }),
      )
    })

    const textNode = root.querySelector('#target')!.firstChild!

    await act(async () => {
      selectText(textNode, 9, textNode, 16)
      document.dispatchEvent(new dom.MouseEvent('mouseup', { bubbles: true }) as unknown as Event)
      await new Promise((resolve) => setTimeout(resolve, 60))
    })

    const button = document.body.querySelector<HTMLButtonElement>('button[aria-label="Quote"]')

    assert.ok(button)
    assert.equal(button.closest('[role="toolbar"]')?.getAttribute('aria-label'), 'Quote')

    // Escape closes it.
    await act(async () => {
      document.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as unknown as Event,
      )
    })
    assert.equal(document.body.querySelector('button[aria-label="Quote"]'), null)

    // Keyboard selection opens popover via keyup and Tab moves focus onto Quote button.
    await act(async () => {
      selectText(textNode, 9, textNode, 16)
      document.dispatchEvent(
        new dom.KeyboardEvent('keyup', {
          key: 'ArrowRight',
          shiftKey: true,
          bubbles: true,
        }) as unknown as Event,
      )
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    const kbButton = document.body.querySelector<HTMLButtonElement>('button[aria-label="Quote"]')

    assert.ok(kbButton)
    await act(async () => {
      document.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }) as unknown as Event,
      )
    })
    assert.equal(document.activeElement, kbButton)

    // Pressing Tab again from the focused Quote button dismisses instead of trapping focus.
    await act(async () => {
      document.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }) as unknown as Event,
      )
    })
    assert.equal(document.body.querySelector('button[aria-label="Quote"]'), null)

    // Re-open via mouseup, then scroll closes it.
    await act(async () => {
      selectText(textNode, 9, textNode, 16)
      document.dispatchEvent(new dom.MouseEvent('mouseup', { bubbles: true }) as unknown as Event)
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    assert.ok(document.body.querySelector('button[aria-label="Quote"]'))

    await act(async () => {
      root.dispatchEvent(new dom.Event('scroll', { bubbles: false }) as unknown as Event)
    })
    assert.equal(document.body.querySelector('button[aria-label="Quote"]'), null)

    // Re-open and click Quote.
    await act(async () => {
      selectText(textNode, 9, textNode, 16)
      document.dispatchEvent(new dom.MouseEvent('mouseup', { bubbles: true }) as unknown as Event)
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    const activeButton = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Quote"]',
    )

    assert.ok(activeButton)
    await act(async () => {
      activeButton.click()
    })

    expect(quoted).toEqual([{ messageId: 'm-42', authorName: 'Assistant', text: 'insight' }])
    assert.equal(window.getSelection()?.isCollapsed, true)
    assert.equal(document.body.querySelector('button[aria-label="Quote"]'), null)

    // Does not render when active is false (readOnly).
    await act(async () => {
      reactRoot.render(
        createElement(QuotePopover, {
          rootRef,
          active: false,
          onQuote: (item) => quoted.push(item),
        }),
      )
    })
    await act(async () => {
      selectText(textNode, 0, textNode, 8)
      document.dispatchEvent(new dom.MouseEvent('mouseup', { bubbles: true }) as unknown as Event)
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    assert.equal(document.body.querySelector('button[aria-label="Quote"]'), null)

    await act(async () => reactRoot.unmount())
  })
})

test('the image action receives only selected prose from a finished reply', async () => {
  const root = document.createElement('div')
  const mount = document.createElement('div')

  root.innerHTML = `<div data-quotable-message-id="reply" data-quotable-author="Private name">
    <div data-conclusion-text=""><p id="first">Only this.</p><pre>private command</pre><p id="last">Closing.</p></div>
    <p id="technical">Technical notes</p>
  </div>`
  document.body.append(root, mount)
  const images: { messageId: string; text: string }[] = []
  const projects: QuoteSelectionTarget[] = []
  const app = createRoot(mount)

  await act(async () =>
    app.render(
      createElement(QuotePopover, {
        rootRef: { current: root },
        active: true,
        onImage: (image) => images.push(image),
        onSelectProject: (selection) => projects.push(selection),
      }),
    ),
  )

  const first = root.querySelector('#first')!.firstChild!
  const last = root.querySelector('#last')!.firstChild!
  const technical = root.querySelector('#technical')!.firstChild!

  expect(readSelectionQuote(root, selectText(technical, 0, technical, 9))?.conclusion).toBe(false)
  expect(readSelectionQuote(root, selectText(first, 0, last, 7))?.conclusion).toBe(false)

  await act(async () => {
    selectText(technical, 0, technical, 9)
    document.dispatchEvent(new dom.MouseEvent('mouseup', { bubbles: true }) as unknown as Event)
    await new Promise((resolve) => setTimeout(resolve, 65))
  })
  const project = Array.from(document.querySelectorAll('button')).find(
    (el) => el.textContent?.trim() === 'Create project',
  )

  assert.ok(project)
  assert.equal(
    Array.from(document.querySelectorAll('button')).some(
      (el) => el.textContent?.trim() === 'Prepare image',
    ),
    false,
  )
  await act(async () => project.click())
  expect(projects[0]?.text).toBe('Technical')

  await act(async () => {
    selectText(first, 0, first, 10)
    document.dispatchEvent(new dom.MouseEvent('mouseup', { bubbles: true }) as unknown as Event)
    await new Promise((resolve) => setTimeout(resolve, 65))
  })
  const button = Array.from(document.querySelectorAll('button')).find(
    (el) => el.textContent?.trim() === 'Prepare image',
  )

  assert.ok(button)
  await act(async () => button.click())
  expect(images).toEqual([{ messageId: 'reply', text: 'Only this.' }])
  await act(async () => app.unmount())
})
