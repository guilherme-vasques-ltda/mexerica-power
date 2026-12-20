// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, lazy, Suspense, useState } from 'react'

const dom = new Window({ url: 'https://app.mexerica.test/' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const captured: { error: unknown; props?: Record<string, unknown> }[] = []

mock.module('../../lib/analytics', () => ({
  captureRendererException: (error: unknown, props?: Record<string, unknown>) => {
    captured.push({ error, props })

    return 'evt-1'
  },
}))

const { CHUNK_RELOAD_STORAGE_KEY, resetChunkReloadGuardForTests } = await import('./chunkReload')
const { PanelErrorBoundary } = await import('./PanelErrorBoundary')
const { createRoot } = await import('react-dom/client')

let reloadCalls = 0
const originalConsoleError = console.error

beforeEach(() => {
  captured.length = 0
  reloadCalls = 0
  resetChunkReloadGuardForTests()
  dom.sessionStorage.clear()
  dom.document.body.innerHTML = ''
  Object.defineProperty(dom.window.location, 'reload', {
    configurable: true,
    value: () => {
      reloadCalls += 1
    },
  })
})

async function suppressReactErrorBoundaryLogs<T>(fn: () => Promise<T> | T): Promise<T> {
  console.error = () => {
    /* suppressed during intentional error boundary tests */
  }
  try {
    return await fn()
  } finally {
    console.error = originalConsoleError
  }
}

function Bomb({ shouldThrow, message = 'boom' }: { shouldThrow: boolean; message?: string }) {
  if (shouldThrow) throw new Error(message)

  return createElement('div', { 'data-testid': 'healthy-child' }, 'Healthy panel')
}

async function mount(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await suppressReactErrorBoundaryLogs(() => act(() => root.render(element)))

  return {
    container,
    render: (next: ReturnType<typeof createElement>) =>
      suppressReactErrorBoundaryLogs(() => act(() => root.render(next))),
    unmount: () => act(() => root.unmount()),
  }
}

test('renders children normally when no error occurs', async () => {
  const view = await mount(
    createElement(
      PanelErrorBoundary,
      { panel: 'chat', resetKey: 's1' },
      createElement(Bomb, { shouldThrow: false }),
    ),
  )

  try {
    assert.ok(view.container.querySelector('[data-testid="healthy-child"]'))
    assert.equal(view.container.querySelector('[role="alert"]'), null)
  } finally {
    await view.unmount()
  }
})

test('isolates render errors per panel, keeps siblings alive, masks/truncates detail, and reports telemetry', async () => {
  function Sibling() {
    const [count, setCount] = useState(0)

    return createElement(
      'button',
      {
        type: 'button',
        'data-testid': 'sibling-btn',
        onClick: () => {
          setCount((c) => c + 1)
        },
      },
      `Sibling ${String(count)}`,
    )
  }

  const longMessage = 'X'.repeat(240)
  const view = await mount(
    createElement(
      'div',
      null,
      createElement(Sibling),
      createElement(
        PanelErrorBoundary,
        { panel: 'dock-tab', resetKey: 'tab-1' },
        createElement(Bomb, { shouldThrow: true, message: longMessage }),
      ),
    ),
  )

  try {
    const alert = view.container.querySelector('[role="alert"]')
    const masked = view.container.querySelector('[data-ph-mask]')
    const sibling = view.container.querySelector('[data-testid="sibling-btn"]') as HTMLButtonElement

    assert.ok(alert)
    assert.equal(alert.getAttribute('data-panel-error-boundary'), 'dock-tab')
    assert.ok(alert.textContent?.includes('This panel could not be displayed.'))
    assert.ok(masked)
    assert.equal(masked.textContent?.length, 201)
    assert.ok(masked.textContent?.endsWith('…'))

    assert.equal(captured.length, 1)
    assert.equal(captured[0]?.props?.kind, 'panel_render_error')
    assert.equal(captured[0]?.props?.panel, 'dock-tab')
    assert.equal(captured[0]?.props?.chunk_error, false)

    assert.equal(sibling.textContent, 'Sibling 0')
    await act(() => sibling.click())
    assert.equal(sibling.textContent, 'Sibling 1')
  } finally {
    await view.unmount()
  }
})

test('automatically clears the error when resetKey changes', async () => {
  const view = await mount(
    createElement(
      PanelErrorBoundary,
      { panel: 'chat', resetKey: 'session-1' },
      createElement(Bomb, { shouldThrow: true }),
    ),
  )

  try {
    assert.ok(view.container.querySelector('[role="alert"]'))
    await view.render(
      createElement(
        PanelErrorBoundary,
        { panel: 'chat', resetKey: 'session-2' },
        createElement(Bomb, { shouldThrow: false }),
      ),
    )
    assert.equal(view.container.querySelector('[role="alert"]'), null)
    assert.ok(view.container.querySelector('[data-testid="healthy-child"]'))
  } finally {
    await view.unmount()
  }
})

test('supports manual Try again + onReset, modal Close, silent variant, and custom fallback', async () => {
  let resetCalls = 0
  let closeCalls = 0
  let shouldThrow = true

  function TransientBomb() {
    if (shouldThrow) throw new Error('transient')

    return createElement('div', { 'data-testid': 'healthy-child' }, 'Healthy panel')
  }

  function Wrapper({ resetKey }: { resetKey: string }) {
    return createElement(
      PanelErrorBoundary,
      {
        panel: 'settings',
        variant: 'modal',
        resetKey,
        onReset: () => {
          resetCalls += 1
          shouldThrow = false
        },
        onClose: () => {
          closeCalls += 1
        },
      },
      createElement(TransientBomb),
    )
  }

  const view = await mount(createElement(Wrapper, { resetKey: 'open-1' }))

  try {
    const tryAgainBtn = [...view.container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Try again'),
    )

    assert.ok(tryAgainBtn)
    await act(() => tryAgainBtn.click())
    assert.equal(resetCalls, 1)
    assert.ok(view.container.querySelector('[data-testid="healthy-child"]'))

    shouldThrow = true
    await view.render(createElement(Wrapper, { resetKey: 'open-2' }))
    const closeBtn = [...view.container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Close'),
    )

    assert.ok(closeBtn)
    await act(() => closeBtn.click())
    assert.equal(closeCalls, 1)
    assert.equal(view.container.querySelector('[role="alert"]'), null)
  } finally {
    await view.unmount()
  }

  const silentView = await mount(
    createElement(
      'div',
      { 'data-testid': 'parent' },
      createElement(
        PanelErrorBoundary,
        { panel: 'confetti', variant: 'silent' },
        createElement(Bomb, { shouldThrow: true }),
      ),
    ),
  )

  try {
    assert.equal(silentView.container.querySelector('[role="alert"]'), null)
    assert.equal(silentView.container.querySelector('[data-testid="parent"]')?.innerHTML, '')
  } finally {
    await silentView.unmount()
  }

  const customView = await mount(
    createElement(
      PanelErrorBoundary,
      {
        panel: 'topbar',
        fallback: createElement('div', { 'data-testid': 'bare-topbar' }, 'Bare TopBar'),
      },
      createElement(Bomb, { shouldThrow: true }),
    ),
  )

  try {
    assert.ok(customView.container.querySelector('[data-testid="bare-topbar"]'))
    assert.equal(customView.container.querySelector('[role="alert"]'), null)
  } finally {
    await customView.unmount()
  }
})

test('triggers safe chunk reload once outside cooldown, and shows Reload fallback when cooldown is active', async () => {
  const chunkMessage = 'Failed to fetch dynamically imported module: https://app/assets/Settings.js'
  const firstView = await mount(
    createElement(
      PanelErrorBoundary,
      { panel: 'settings', resetKey: 'k1' },
      createElement(Bomb, { shouldThrow: true, message: chunkMessage }),
    ),
  )

  try {
    assert.equal(reloadCalls, 1)
    assert.ok(dom.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY))
  } finally {
    await firstView.unmount()
  }

  // Simulate a fresh page load within the 60-minute cooldown window.
  resetChunkReloadGuardForTests()
  const secondView = await mount(
    createElement(
      PanelErrorBoundary,
      { panel: 'settings', resetKey: 'k2' },
      createElement(Bomb, { shouldThrow: true, message: chunkMessage }),
    ),
  )

  try {
    assert.equal(reloadCalls, 1)
    const alert = secondView.container.querySelector('[role="alert"]')

    assert.ok(alert)
    assert.ok(
      alert.textContent?.includes(
        'A newer version is available, so this panel could not load. Reload to update.',
      ),
    )
    assert.equal(secondView.container.querySelector('[data-ph-mask]'), null)

    const reloadBtn = [...secondView.container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Reload'),
    )

    assert.ok(reloadBtn)
    await act(() => reloadBtn.click())
    assert.equal(reloadCalls, 2)
  } finally {
    await secondView.unmount()
  }
})

test('modal without onClose can be dismissed via Close button and backdrop click', async () => {
  const closeView = await mount(
    createElement(
      PanelErrorBoundary,
      { panel: 'box-paywall', variant: 'modal', resetKey: 'u1' },
      createElement(Bomb, { shouldThrow: true }),
    ),
  )

  try {
    const closeBtn = [...closeView.container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Close'),
    )

    assert.ok(closeBtn)
    assert.ok(closeView.container.querySelector('[data-panel-error-backdrop]'))
    await act(() => closeBtn.click())
    assert.equal(closeView.container.querySelector('[role="alert"]'), null)
    assert.equal(closeView.container.querySelector('[data-panel-error-backdrop]'), null)
    assert.equal(closeView.container.innerHTML, '')
  } finally {
    await closeView.unmount()
  }

  const backdropView = await mount(
    createElement(
      PanelErrorBoundary,
      { panel: 'step-up-prompt', variant: 'modal', resetKey: 'u1' },
      createElement(Bomb, { shouldThrow: true }),
    ),
  )

  try {
    const backdrop = backdropView.container.querySelector(
      '[data-panel-error-backdrop]',
    ) as HTMLElement | null

    assert.ok(backdrop)
    await act(() => backdrop.click())
    assert.equal(backdropView.container.querySelector('[role="alert"]'), null)
    assert.equal(backdropView.container.innerHTML, '')
  } finally {
    await backdropView.unmount()
  }
})

test('failed React.lazy chunk under reload cooldown stays dismissed when Close toggles resetKey to false', async () => {
  dom.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(Date.now()))

  const BrokenLazyModal = lazy(() =>
    Promise.reject(
      new TypeError('Failed to fetch dynamically imported module: https://app/assets/Search.js'),
    ),
  )

  function ModalHost({ useBooleanKey }: { useBooleanKey: boolean }) {
    const [open, setOpen] = useState(true)
    const stringKey = open ? 'team-1' : false

    return createElement(
      'div',
      null,
      createElement(
        'button',
        {
          type: 'button',
          'data-testid': 'reopen-btn',
          onClick: () => setOpen(true),
        },
        open ? 'Opened' : 'Closed',
      ),
      createElement(
        PanelErrorBoundary,
        {
          panel: useBooleanKey ? 'shortcuts-help' : 'workspace-search',
          variant: 'modal',
          resetKey: useBooleanKey ? open : stringKey,
          onClose: () => setOpen(false),
        },
        createElement(Suspense, { fallback: null }, createElement(BrokenLazyModal)),
      ),
    )
  }

  for (const useBooleanKey of [false, true]) {
    const view = await mount(createElement(ModalHost, { useBooleanKey }))

    try {
      await suppressReactErrorBoundaryLogs(() =>
        act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 20))
        }),
      )
      assert.equal(reloadCalls, 0)
      assert.ok(view.container.querySelector('[role="alert"]'))

      const closeBtn = [...view.container.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Close'),
      )

      assert.ok(closeBtn)
      await suppressReactErrorBoundaryLogs(() => act(() => closeBtn.click()))

      assert.equal(view.container.querySelector('[role="alert"]'), null)
      assert.equal(view.container.querySelector('[data-panel-error-backdrop]'), null)

      const reopenBtn = view.container.querySelector(
        '[data-testid="reopen-btn"]',
      ) as HTMLButtonElement

      assert.equal(reopenBtn.textContent, 'Closed')

      // Reopening resets dismissed state so the user can try opening again.
      await suppressReactErrorBoundaryLogs(() => act(() => reopenBtn.click()))
      assert.equal(reopenBtn.textContent, 'Opened')
      assert.ok(view.container.querySelector('[role="alert"]'))

      // And backdrop click also dismisses without trapping.
      const backdrop = view.container.querySelector(
        '[data-panel-error-backdrop]',
      ) as HTMLElement | null

      assert.ok(backdrop)
      await suppressReactErrorBoundaryLogs(() => act(() => backdrop.click()))
      assert.equal(view.container.querySelector('[role="alert"]'), null)
      assert.equal(reopenBtn.textContent, 'Closed')
    } finally {
      await view.unmount()
    }
  }
})

test('dismissing a popup clears when a new request ID arrives, while mandatory panel has no Close', async () => {
  type Req = { id: number; fail: boolean } | null

  function PopupHost() {
    const [request, setRequest] = useState<Req>({ id: 1, fail: true })

    return createElement(
      'div',
      null,
      createElement(
        'button',
        {
          type: 'button',
          'data-testid': 'new-request-btn',
          onClick: () => setRequest({ id: 2, fail: false }),
        },
        'Open next',
      ),
      createElement(
        PanelErrorBoundary,
        {
          panel: 'box-paywall',
          variant: 'modal',
          resetKey: request ? request.id : false,
          onClose: () => setRequest(null),
        },
        request
          ? createElement(Bomb, { shouldThrow: request.fail })
          : createElement('div', { 'data-testid': 'idle' }),
      ),
    )
  }

  const popupView = await mount(createElement(PopupHost))

  try {
    const closeBtn = [...popupView.container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Close'),
    )

    assert.ok(closeBtn)
    await suppressReactErrorBoundaryLogs(() => act(() => closeBtn.click()))
    assert.equal(popupView.container.querySelector('[role="alert"]'), null)

    const nextBtn = popupView.container.querySelector(
      '[data-testid="new-request-btn"]',
    ) as HTMLButtonElement

    await act(() => nextBtn.click())
    assert.ok(popupView.container.querySelector('[data-testid="healthy-child"]'))
  } finally {
    await popupView.unmount()
  }

  const mandatoryView = await mount(
    createElement(
      PanelErrorBoundary,
      { panel: 'onboarding', variant: 'panel', resetKey: 'u1' },
      createElement(Bomb, { shouldThrow: true }),
    ),
  )

  try {
    const buttons = [...mandatoryView.container.querySelectorAll('button')]

    assert.equal(
      buttons.find((b) => b.textContent?.includes('Close')),
      undefined,
    )
    assert.equal(mandatoryView.container.querySelector('[data-panel-error-backdrop]'), null)
    assert.ok(buttons.find((b) => b.textContent?.includes('Try again')))
    assert.ok(buttons.find((b) => b.textContent?.includes('Reload')))
  } finally {
    await mandatoryView.unmount()
  }
})
