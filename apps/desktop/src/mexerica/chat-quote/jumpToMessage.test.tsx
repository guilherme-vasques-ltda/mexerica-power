// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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
const { HIGHLIGHT_CLASS, jumpToMessage, useScopedQuoteJump } = await import('./jumpToMessage')

function mockBox(el: HTMLElement, { top, height }: { top: number; height: number }) {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      top,
      bottom: top + height,
      left: 0,
      right: 400,
      width: 400,
      height,
      x: 0,
      y: top,
      toJSON: () => ({}),
    }),
  })
  Object.defineProperty(el, 'offsetHeight', { configurable: true, value: height })
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: height })
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('jumpToMessage', () => {
  test('without a scrollRoot it uses the one the message is in, so the view is taken back there', async () => {
    const root = document.createElement('div')
    const message = document.createElement('div')
    const calls: ScrollToOptions[] = []

    root.setAttribute('data-quote-scroll-root', '')
    mockBox(root, { top: 0, height: 400 })
    root.scrollTo = ((opts: ScrollToOptions) => calls.push(opts)) as typeof root.scrollTo
    message.setAttribute('data-post-id', 'p-1')
    mockBox(message, { top: 900, height: 80 })
    root.append(message)
    document.body.append(root)

    assert.equal(jumpToMessage('p-1'), true)
    // The chat pulled itself back to its end before the scroll got anywhere.
    root.dispatchEvent(new dom.Event('scrollend') as unknown as Event)
    expect(calls.map(({ top, behavior }) => [top, behavior])).toEqual([
      [740, 'smooth'],
      [740, 'auto'],
    ])
  })

  test('scrolls inside active scrollRoot only, calls onBeforeJump, and highlights temporarily', async () => {
    const hiddenTab = document.createElement('div')
    const hiddenMsg = document.createElement('div')

    hiddenTab.setAttribute('hidden', '')
    hiddenMsg.setAttribute('data-message-id', 'm-1')
    hiddenTab.append(hiddenMsg)

    const scrollRoot = document.createElement('div')
    const targetMsg = document.createElement('div')
    const scrollCalls: ScrollToOptions[] = []

    scrollRoot.setAttribute('data-quote-scroll-root', '')
    scrollRoot.scrollTop = 100
    mockBox(scrollRoot, { top: 50, height: 400 })
    scrollRoot.scrollTo = ((opts: ScrollToOptions) => {
      scrollCalls.push(opts)
    }) as typeof scrollRoot.scrollTo

    targetMsg.setAttribute('data-message-id', 'm-1')
    mockBox(targetMsg, { top: 250, height: 80 })
    scrollRoot.append(targetMsg)
    document.body.append(hiddenTab, scrollRoot)

    let locked = 0

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false }),
    })

    const landed = jumpToMessage('m-1', {
      scrollRoot,
      onBeforeJump: () => {
        locked += 1
      },
    })

    assert.equal(landed, true)
    assert.equal(locked, 1)
    assert.equal(hiddenMsg.classList.contains(HIGHLIGHT_CLASS), false)
    assert.equal(targetMsg.classList.contains(HIGHLIGHT_CLASS), true)
    expect(scrollCalls[0]).toEqual({ top: 140, behavior: 'smooth' })
  })

  test('expands CollapsedWorkView before scrolling and respects prefers-reduced-motion', async () => {
    const scrollRoot = document.createElement('div')
    const fold = document.createElement('div')
    const toggle = document.createElement('button')
    const anchor = document.createElement('div')
    const scrollCalls: ScrollToOptions[] = []

    mockBox(scrollRoot, { top: 0, height: 500 })
    scrollRoot.scrollTo = ((opts: ScrollToOptions) => {
      scrollCalls.push(opts)
    }) as typeof scrollRoot.scrollTo

    fold.setAttribute('data-chat-fold', '')
    toggle.setAttribute('data-chat-fold-toggle', '')
    toggle.setAttribute('aria-expanded', 'false')
    anchor.setAttribute('data-message-id', 'm-folded')
    anchor.setAttribute('data-chat-fold-anchor', '')
    mockBox(anchor, { top: 200, height: 60 })

    let expanded = 0

    toggle.addEventListener('click', () => {
      expanded += 1
      toggle.setAttribute('aria-expanded', 'true')
      anchor.removeAttribute('data-chat-fold-anchor')
    })

    fold.append(toggle, anchor)
    scrollRoot.append(fold)
    document.body.append(scrollRoot)

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: true }),
    })

    const firstPass = jumpToMessage('m-folded', { scrollRoot })

    assert.equal(firstPass, false)
    assert.equal(expanded, 1)

    await new Promise((resolve) => setTimeout(resolve, 40))

    assert.equal(anchor.classList.contains(HIGHLIGHT_CLASS), true)
    expect(scrollCalls[0]).toEqual({ top: 0, behavior: 'auto' })
  })

  test('useScopedQuoteJump triggers onLoadEarlier once when missing and retries after messages load', async () => {
    const scrollRoot = document.createElement('div')
    const mount = document.createElement('div')

    mockBox(scrollRoot, { top: 0, height: 400 })
    scrollRoot.scrollTo = (() => {}) as typeof scrollRoot.scrollTo
    document.body.append(scrollRoot, mount)

    let jumpHandler: ((id: string) => void) | null = null
    let loadCalls = 0

    function Harness({
      hasEarlier,
      loadingEarlier,
      revision,
    }: {
      hasEarlier: boolean
      loadingEarlier: boolean
      revision: number
    }) {
      jumpHandler = useScopedQuoteJump({
        scrollRootRef: { current: scrollRoot },
        hasEarlier,
        loadingEarlier,
        onLoadEarlier: () => {
          loadCalls += 1
        },
        revision,
      })

      return null
    }

    const root = createRoot(mount)

    await act(async () => {
      root.render(createElement(Harness, { hasEarlier: true, loadingEarlier: false, revision: 1 }))
    })

    await act(async () => {
      jumpHandler?.('older-msg')
    })
    assert.equal(loadCalls, 1)

    // Repeated click while pending does not fire duplicate loads.
    await act(async () => {
      jumpHandler?.('older-msg')
    })
    assert.equal(loadCalls, 1)

    const loaded = document.createElement('div')

    loaded.setAttribute('data-message-id', 'older-msg')
    mockBox(loaded, { top: 120, height: 40 })
    scrollRoot.append(loaded)

    await act(async () => {
      root.render(createElement(Harness, { hasEarlier: false, loadingEarlier: false, revision: 2 }))
      await new Promise((resolve) => setTimeout(resolve, 40))
    })

    assert.equal(loaded.classList.contains(HIGHLIGHT_CLASS), true)
    await act(async () => root.unmount())
  })
})
