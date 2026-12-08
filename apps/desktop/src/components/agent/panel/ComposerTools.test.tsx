// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type { ReactNode } from 'react'

const noop = () => 0
const dom = new Window()
const resizeCallbacks = new Set<ResizeObserverCallback>()
const activePopupObservers = new Set<MutationObserver>()
const pendingRafs = new Map<number, FrameRequestCallback>()
let nextRafId = 1

class MockResizeObserver implements ResizeObserver {
  observe = noop
  unobserve = noop
  constructor(private readonly callback: ResizeObserverCallback) {
    resizeCallbacks.add(callback)
  }
  disconnect() {
    resizeCallbacks.delete(this.callback)
  }
}

class TrackedMutationObserver extends dom.MutationObserver {
  override observe(target: Node, options?: MutationObserverInit) {
    if (options?.attributeFilter?.includes('data-popup-open')) activePopupObservers.add(this)
    super.observe(target, options)
  }
  override disconnect() {
    activePopupObservers.delete(this)
    super.disconnect()
  }
}

const globals: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: MockResizeObserver,
  MutationObserver: TrackedMutationObserver,
  requestAnimationFrame: (callback: FrameRequestCallback) => {
    const id = nextRafId++

    pendingRafs.set(id, callback)

    return id
  },
  cancelAnimationFrame: (id: number) => pendingRafs.delete(id),
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis) && !(key in globals)) globals[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const triggerResize = () => {
  for (const callback of resizeCallbacks) callback([], {} as ResizeObserver)
}
const flushRafs = () => {
  const entries = [...pendingRafs.entries()]

  pendingRafs.clear()
  for (const [, callback] of entries) callback(performance.now())
}
const actFlush = (fn?: () => void | Promise<void>) =>
  act(async () => {
    await fn?.()
    await Promise.resolve()
    await Promise.resolve()
  })

const { createRoot } = await import('react-dom/client')
const { ComposerTools } = await import('./ComposerTools')
const { BypassControlMenu, ComposerAttachmentMenu } = await import('./composerMenus')

const bypassMenu = (onSelect: (value: boolean) => void = noop) =>
  createElement(BypassControlMenu, { bypassControl: { active: false, onSelect }, hero: false })

function ControlledAttachmentMenu() {
  const [open, setOpen] = useState(false)

  return createElement(ComposerAttachmentMenu, {
    open,
    onOpenChange: setOpen,
    readOnly: false,
    hero: false,
    localSessionsBySource: {},
    localSessionsLoading: {},
    localSessionsError: {},
    onOpenSource: noop,
    onAttachSession: noop,
    onSelectAttachment: noop,
    onSelectFolderAttachment: noop,
  })
}

function defineBox(el: HTMLElement, getTop: () => number) {
  Object.defineProperties(el, {
    offsetHeight: { configurable: true, get: () => 28 },
    offsetTop: { configurable: true, get: getTop },
    offsetParent: {
      configurable: true,
      get: () => (el.style.display === 'none' ? null : document.body),
    },
  })
}

function trackEscapes() {
  let count = 0
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') count += 1
  }

  document.addEventListener('keydown', onKeyDown)

  return { get: () => count, dispose: () => document.removeEventListener('keydown', onKeyDown) }
}

const assertOpen = (el: HTMLElement, expectedText?: string) => {
  assert.equal(el.hasAttribute('data-popup-open'), true)
  assert.equal(el.style.display, '')
  assert.equal(el.inert, false)
  if (expectedText) assert.ok(document.body.textContent.includes(expectedText))
}

async function clickMenuItem(label: string) {
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) =>
    el.textContent.includes(label),
  )

  assert.ok(item, `expected menu item containing "${label}"`)
  await actFlush(() => item.click())
}

async function openOverflowItem(host: HTMLElement, label: string) {
  const overflowButton = host.querySelector<HTMLElement>('[data-composer-overflow]')

  assert.ok(overflowButton, 'overflow menu button should be present')
  await actFlush(() => overflowButton.click())
  await clickMenuItem(label)
}

async function mountNarrow(children: ReactNode[], selectors: string[]) {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  await actFlush(() => {
    root.render(
      createElement(
        ComposerTools,
        null,
        ...children,
        createElement('button', { type: 'button', 'data-keep': '' }, 'Runtime'),
      ),
    )
  })
  const controls = selectors.flatMap((selector) => {
    const el = host.querySelector<HTMLElement>(selector)

    return el ? [el] : []
  })
  const keepButton = host.querySelector<HTMLElement>('button[data-keep]')

  assert.equal(controls.length, selectors.length)
  assert.ok(keepButton)
  for (const control of controls) defineBox(control, () => 0)
  defineBox(keepButton, () => (controls.some((c) => c.style.display !== 'none') ? 52 : 0))
  await actFlush(triggerResize)

  return { host, root, controls }
}

test('overflowed BypassControlMenu stays open across ResizeObserver and cleans up on close & unmount', async () => {
  const selected: boolean[] = []
  const escapes = trackEscapes()
  const { host, root, controls } = await mountNarrow(
    [bypassMenu((value) => selected.push(value))],
    ['button[aria-label="Authorization mode"]'],
  )
  const [authButton] = controls

  try {
    assert.equal(authButton.style.display, 'none')
    await openOverflowItem(host, 'Authorization mode')
    assert.equal(authButton.style.display, '')
    assert.equal(authButton.inert, false)
    await actFlush(flushRafs)
    assert.equal(escapes.get(), 0)
    assertOpen(authButton, 'Full Access')
    // ResizeObserver firing while Base UI popup is open must not hide trigger or dispatch Escape.
    await actFlush(triggerResize)
    assert.equal(escapes.get(), 0)
    assertOpen(authButton, 'Full Access')
    await clickMenuItem('Full Access')
    assert.deepEqual(selected, [true])
    assert.equal(authButton.hasAttribute('data-popup-open'), false)
    assert.equal(authButton.style.display, 'none')
    assert.ok(host.querySelector('[data-composer-overflow]'))
    assert.equal(activePopupObservers.size, 0)
    // Re-open and unmount while open: MutationObserver must disconnect cleanly.
    await openOverflowItem(host, 'Authorization mode')
    await actFlush(flushRafs)
    assert.equal(authButton.hasAttribute('data-popup-open'), true)
    assert.equal(activePopupObservers.size, 1)
    await actFlush(() => root.unmount())
    assert.equal(activePopupObservers.size, 0)
  } finally {
    escapes.dispose()
    host.remove()
  }
})

test('plain non-popup overflow button restores layout after fallback and unmount cancels pending rAF', async () => {
  let actionClicks = 0
  const onClick = () => {
    actionClicks += 1
  }
  const { host, root, controls } = await mountNarrow(
    [createElement('button', { type: 'button', 'aria-label': 'Attach', onClick }, 'Attach')],
    ['button[aria-label="Attach"]'],
  )
  const [attachButton] = controls

  try {
    assert.equal(attachButton.style.display, 'none')
    await openOverflowItem(host, 'Attach')
    await actFlush(flushRafs)
    assert.equal(actionClicks, 1)
    await actFlush(() => new Promise<void>((resolve) => setTimeout(resolve, 200)))
    assert.equal(attachButton.style.display, 'none')
    assert.equal(activePopupObservers.size, 0)
    await openOverflowItem(host, 'Attach')
    assert.ok(pendingRafs.size > 0)
    await actFlush(() => root.unmount())
    assert.equal(activePopupObservers.size, 0)
    await actFlush(flushRafs)
    assert.equal(actionClicks, 1)
  } finally {
    host.remove()
  }
})

test('rapid A->B overflow switch hides previous menu, keeps next menu open across resize, and leaks zero observers', async () => {
  const escapes = trackEscapes()
  const { host, root, controls } = await mountNarrow(
    [createElement(ControlledAttachmentMenu), bypassMenu()],
    ['button[aria-label="Add attachment"]', 'button[aria-label="Authorization mode"]'],
  )
  const [attachButton, authButton] = controls

  try {
    assert.equal(attachButton.style.display, 'none')
    assert.equal(authButton.style.display, 'none')
    await openOverflowItem(host, 'Add attachment')
    await actFlush(flushRafs)
    assertOpen(attachButton)
    // Activate Tool B via .click() without outside pointerdown closing Tool A first.
    await openOverflowItem(host, 'Authorization mode')
    assert.equal(attachButton.style.display, 'none')
    await actFlush(flushRafs)
    assert.equal(attachButton.hasAttribute('data-popup-open'), false)
    assert.equal(attachButton.style.display, 'none')
    assertOpen(authButton, 'Full Access')
    // ResizeObserver (even with a stale sibling popup attribute) must not kill open Tool B.
    const escapesBeforeResize = escapes.get()

    attachButton.setAttribute('data-popup-open', '')
    await actFlush(triggerResize)
    assert.equal(escapes.get(), escapesBeforeResize)
    assertOpen(authButton)
    assert.equal(attachButton.style.display, 'none')
    assert.equal(activePopupObservers.size, 1)
    attachButton.removeAttribute('data-popup-open')
    await clickMenuItem('Full Access')
    assert.equal(authButton.style.display, 'none')
    assert.equal(activePopupObservers.size, 0)
    await actFlush(() => root.unmount())
  } finally {
    escapes.dispose()
    host.remove()
  }
})
