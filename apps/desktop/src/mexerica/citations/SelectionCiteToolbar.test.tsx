// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'
import { act, createRef } from 'react'
import { createRoot } from 'react-dom/client'

import { clearCitations, getCitations } from './citationStore.ts'
import { SelectionCiteToolbar } from './SelectionCiteToolbar.tsx'

const dom = new Window({ url: 'https://toolbar.test/' })
const globals: Record<string, unknown> = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  Node: dom.Node,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  Event: dom.Event,
  KeyboardEvent: dom.KeyboardEvent,
  MouseEvent: dom.MouseEvent,
  PointerEvent: dom.PointerEvent,
  requestAnimationFrame: (cb: FrameRequestCallback) => {
    cb(0)

    return 0
  },
  cancelAnimationFrame: () => {},
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const [key, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

function selectText(el: HTMLElement) {
  const range = dom.document.createRange()

  range.selectNodeContents(el)
  Object.defineProperty(range, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ left: 100, top: 200, right: 240, bottom: 220, width: 140, height: 20 }),
  })
  const sel = dom.getSelection()!

  sel.removeAllRanges()
  sel.addRange(range)
  dom.document.dispatchEvent(new dom.Event('selectionchange'))
}

test('SelectionCiteToolbar cites selection, closes on Escape/outside click, and preserves Ctrl+C copy', async () => {
  const draftKey = 'toolbar-test-draft'

  clearCitations(draftKey)
  const viewer = dom.document.createElement('pre')
  const code = dom.document.createElement('code')

  code.textContent = 'first\nsecond line'
  viewer.appendChild(code)
  const host = dom.document.createElement('div')

  dom.document.body.append(viewer, host)

  const ref = createRef<HTMLElement | null>()

  ref.current = viewer as unknown as HTMLElement
  const root = createRoot(host as unknown as Element)

  try {
    await act(async () => {
      root.render(
        <SelectionCiteToolbar
          rootRef={ref}
          draftKey={draftKey}
          target={{ kind: 'file', filePath: 'src/demo.ts', sourceText: code.textContent }}
        />,
      )
    })

    await act(async () => {
      selectText(code as unknown as HTMLElement)
    })
    assert.ok(dom.document.querySelector('[role="toolbar"]'))

    // Ctrl+C copy is never prevented
    const copyEvent = new dom.KeyboardEvent('keydown', {
      key: 'c',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })

    await act(async () => {
      dom.document.dispatchEvent(copyEvent)
    })
    assert.equal(copyEvent.defaultPrevented, false)

    // Escape dismisses toolbar
    await act(async () => {
      dom.document.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    assert.equal(dom.document.querySelector('[role="toolbar"]'), null)

    // Re-open and dismiss on outside pointerdown
    await act(async () => {
      selectText(code as unknown as HTMLElement)
    })
    assert.ok(dom.document.querySelector('[role="toolbar"]'))
    await act(async () => {
      dom.document.body.dispatchEvent(new dom.PointerEvent('pointerdown', { bubbles: true }))
    })
    assert.equal(dom.document.querySelector('[role="toolbar"]'), null)

    // Re-open and click Cite in composer
    await act(async () => {
      selectText(code as unknown as HTMLElement)
    })
    // Scroll inside the toolbar's own comment input must NOT dismiss the toolbar
    const commentBtn = dom.document.querySelector<HTMLButtonElement>(
      'button[aria-label="Add comment"]',
    )

    assert.ok(commentBtn)
    await act(async () => {
      commentBtn.click()
    })
    const commentInput = dom.document.querySelector<HTMLInputElement>('input[type="text"]')

    assert.ok(commentInput)
    await act(async () => {
      commentInput.dispatchEvent(new dom.Event('scroll', { bubbles: false }))
    })
    assert.ok(dom.document.querySelector('[role="toolbar"]'))

    // Click Cite in composer
    const citeButton = [...dom.document.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Cite in composer'),
    )

    assert.ok(citeButton)
    await act(async () => {
      citeButton.click()
    })

    const saved = getCitations(draftKey)

    assert.equal(saved.length, 1)
    assert.equal(saved[0]?.excerpt, 'first\nsecond line')
    assert.deepEqual(saved[0]?.source, {
      kind: 'file',
      filePath: 'src/demo.ts',
      startLine: 1,
      endLine: 2,
    })
    assert.equal(dom.document.querySelector('[role="toolbar"]'), null)
  } finally {
    await act(async () => root.unmount())
    viewer.remove()
    host.remove()
    clearCitations(draftKey)
  }
})
