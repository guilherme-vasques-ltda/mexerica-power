// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, describe, mock, test } from 'bun:test'

const { Window } = await import('../../../apps/desktop/node_modules/happy-dom/lib/index.js')

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..', '..')
const DESKTOP_SRC = path.join(REPO_ROOT, 'apps', 'desktop', 'src')
const DESKTOP_ELECTRON = path.join(REPO_ROOT, 'apps', 'desktop', 'electron')

const dom = new Window({ url: 'https://app.example.test/' })
const resizeCallbacks = new Set<() => void>()

class TestResizeObserver {
  private readonly cb: () => void

  constructor(cb: () => void) {
    this.cb = cb
  }

  observe() {
    resizeCallbacks.add(this.cb)
  }

  unobserve() {}

  disconnect() {
    resizeCallbacks.delete(this.cb)
  }
}

function triggerResizeObservers() {
  for (const cb of [...resizeCallbacks]) cb()
}

const apiHandlers: Record<string, (...args: unknown[]) => unknown> = {
  takeWindowSurface: () => Promise.resolve(null),
  reportWindowSurface: () => {},
  apiUrlSync: () => 'http://localhost:0',
  sendUsageData: () => false,
  sendDiagnostics: () => false,
  mexericaReactionCapabilities: () => Promise.resolve({ reactions: false, botReactions: false }),
  mexericaVoiceCapabilities: () => Promise.resolve(null),
  mexericaVoiceKeys: () => Promise.resolve([]),
}

const apiProxy = new Proxy(apiHandlers, {
  get(target, prop) {
    if (typeof prop === 'string' && prop in target) return target[prop]

    return () => Promise.resolve(null)
  },
})

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) {
    try {
      Object.defineProperty(globalThis, key, {
        configurable: true,
        writable: true,
        value: (dom as unknown as Record<string, unknown>)[key],
      })
    } catch {
      // Skip non-configurable host properties.
    }
  }
}

Object.assign(dom as unknown as Record<string, unknown>, {
  api: apiProxy,
  ResizeObserver: TestResizeObserver,
})
Object.assign(globalThis as unknown as Record<string, unknown>, {
  window: dom,
  self: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  sessionStorage: dom.sessionStorage,
  ResizeObserver: TestResizeObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
})

const React = await import('../../../apps/desktop/node_modules/react/index.js')
const { act, memo, useContext, useEffect, useState } = React
const { createRoot } = await import('../../../apps/desktop/node_modules/react-dom/client.js')
const { QueryClient, QueryClientProvider } =
  await import('../../../apps/desktop/node_modules/@tanstack/react-query/build/modern/index.js')
const { queryClient: appQueryClient } =
  await import('../../../apps/desktop/src/lib/query/client.ts')
const { ConnectCardContext } =
  await import('../../../apps/desktop/src/components/agent/panel/connectCardContext.ts')

const streamdownControlsLog: unknown[] = []
const connectCardValues: unknown[] = []
let connectCardConsumerRenders = 0

const ConnectCardSpy = memo(function ConnectCardSpy() {
  const value = useContext(ConnectCardContext)

  connectCardConsumerRenders += 1
  connectCardValues.push(value)

  return React.createElement('div', { 'data-connect-spy': String(connectCardConsumerRenders) })
})

mock.module(path.resolve(DESKTOP_SRC, 'mexerica/AppIconPicker.tsx'), () => ({
  AppIconPicker: () => null,
}))

mock.module('streamdown', () => ({
  defaultRehypePlugins: {},
  defaultRemarkPlugins: {},
  Streamdown: (props: { controls?: unknown; children?: React.ReactNode }) => {
    streamdownControlsLog.push(props.controls)

    return React.createElement('div', { 'data-streamdown': '' }, props.children)
  },
}))

mock.module(path.resolve(DESKTOP_SRC, 'components/agent/panel/Conversation.tsx'), () => ({
  RetainedConversations: () => React.createElement(ConnectCardSpy),
}))

mock.module(path.resolve(DESKTOP_SRC, 'components/agent/panel/Composer.tsx'), () => ({
  Composer: () => null,
}))

mock.module(path.resolve(DESKTOP_SRC, 'mexerica/voice/live-call/LiveCall.tsx'), () => ({
  MexericaLiveCall: () => null,
  LiveCallButton: () => null,
}))

const splitMod = (await import('../../../apps/desktop/src/app/workspace/splitLayout.ts')) as Record<
  string,
  unknown
>
const { parseWindowSurface } = await import(
  path.resolve(DESKTOP_ELECTRON, 'main/window-session-core.ts')
)
const { WorkspaceSplits } =
  await import('../../../apps/desktop/src/app/workspace/WorkspaceSplits.tsx')
const { SplitDividers } = await import('../../../apps/desktop/src/app/workspace/SplitDividers.tsx')
const { useWorkspacePane } =
  await import('../../../apps/desktop/src/app/workspace/WorkspacePaneContext.ts')
const { createWorkspaceStore } =
  await import('../../../apps/desktop/src/app/workspace/store/workspaceStore.ts')
const { createWorkspaceState, teamScopeOf } =
  await import('../../../apps/desktop/src/app/workspace/store/workspaceState.ts')
const { SettingsPage } = await import('../../../apps/desktop/src/views/SettingsPage.tsx')
const { Modal } = await import('../../../apps/desktop/src/components/Modal.tsx')
const { ChatContextStatus } =
  await import('../../../apps/desktop/src/mexerica/chat/ChatContextStatus.tsx')
const { JumpToLatestButton } =
  await import('../../../apps/desktop/src/components/agent/panel/JumpToLatestButton.tsx')
const { ToolRunView } =
  await import('../../../apps/desktop/src/components/agent/panel/ToolRunView.tsx')
const { ComposerTools } =
  await import('../../../apps/desktop/src/components/agent/panel/composerControls.tsx')
const { PanelConversationPage } =
  await import('../../../apps/desktop/src/components/agent/panel/panelViews.tsx')
const { AssistantMessage } =
  await import('../../../apps/desktop/src/components/agent/panel/AssistantMessage.tsx')
const { DecisionCardsProvider } =
  await import('../../../apps/desktop/src/components/agent/panel/DecisionCardsProvider.tsx')
const { AskedCardsContext, DecisionAnswersContext } =
  await import('../../../apps/desktop/src/components/agent/panel/decisionAnswers.ts')
const { MessageResponse } =
  await import('../../../apps/desktop/src/components/agent/MessageResponse.tsx')
const { SidebarNavItem } = await import('../../../apps/desktop/src/components/SidebarNavItem.tsx')
const { nestItems } = await import('../../../apps/desktop/src/components/sidebar/nest-items.ts')
const { SidebarSectionRow } =
  await import('../../../apps/desktop/src/components/sidebar/SidebarSectionRow.tsx')
const { ChannelMessage } =
  await import('../../../apps/desktop/src/components/channels/ChannelPost.tsx')
const { ChannelMessages } =
  await import('../../../apps/desktop/src/components/channels/ChannelMessages.tsx')

const mountedRoots: Array<{ root: ReturnType<typeof createRoot>; host: HTMLDivElement }> = []

async function mount(element: React.ReactElement) {
  const host = document.createElement('div')

  document.body.appendChild(host)
  const root = createRoot(host)

  mountedRoots.push({ root, host })
  await act(async () => {
    root.render(element)
  })

  return {
    host,
    rerender: async (next: React.ReactElement) => {
      await act(async () => {
        root.render(next)
      })
    },
    unmount: async () => {
      await act(async () => {
        root.unmount()
      })
      host.remove()
    },
  }
}

afterEach(async () => {
  while (mountedRoots.length > 0) {
    const entry = mountedRoots.pop()!

    await act(async () => {
      entry.root.unmount()
    })
    entry.host.remove()
  }
  resizeCallbacks.clear()
  document.documentElement.classList.remove('titlebar-drag-suspended')
})

afterAll(async () => {
  appQueryClient.clear()
  await dom.happyDOM.close()
})

const testUser = {
  id: 'user-tier3-1',
  name: 'Mexerica Tester',
  email: 'tester@mexerica.test',
  username: 'mexerica-tester',
}

describe('Tier 3 — Desktop Overhaul UI Interactions & Streaming Stability', () => {
  describe('Group 1 — Split Layout Math & Session Persistence (F18)', () => {
    test('splitDividers, resizeSplit with 0.15 min-fraction clamp, and equalizeSplit omitting weights', () => {
      assert.equal(
        typeof splitMod.splitDividers,
        'function',
        'splitLayout.ts must export splitDividers()',
      )
      assert.equal(
        typeof splitMod.resizeSplit,
        'function',
        'splitLayout.ts must export resizeSplit()',
      )
      assert.equal(
        typeof splitMod.equalizeSplit,
        'function',
        'splitLayout.ts must export equalizeSplit()',
      )

      const paneRects = splitMod.paneRects as (
        layout: unknown,
      ) => Array<{ id: string; left: number; top: number; width: number; height: number }>
      const splitDividers = splitMod.splitDividers as (
        layout: unknown,
      ) => Array<Record<string, unknown>>
      const resizeSplit = splitMod.resizeSplit as (
        layout: unknown,
        pathArg: number[],
        index: number,
        deltaPct: number,
        minFraction?: number,
      ) => Record<string, unknown>
      const equalizeSplit = splitMod.equalizeSplit as (
        layout: unknown,
        pathArg: number[],
      ) => Record<string, unknown>

      const layout = { direction: 'row', children: [{ id: 'a' }, { id: 'b' }] }
      const dividers = splitDividers(layout)

      assert.equal(dividers.length, 1, '2-pane row layout must produce 1 divider')
      const divider = dividers[0]
      const divPath = (Array.isArray(divider.path) ? divider.path : []) as number[]
      const divIndex = typeof divider.index === 'number' ? divider.index : 0

      let resized = resizeSplit(layout, divPath, divIndex, 20)
      let rects = paneRects(resized)
      let rectA = rects.find((r) => r.id === 'a')!
      let rectB = rects.find((r) => r.id === 'b')!
      let unitScale = 100

      if (Math.abs(rectA.width - 85) < 0.5 && Math.abs(rectB.width - 15) < 0.5) {
        unitScale = 1
        resized = resizeSplit(layout, divPath, divIndex, 0.2)
        rects = paneRects(resized)
        rectA = rects.find((r) => r.id === 'a')!
        rectB = rects.find((r) => r.id === 'b')!
      }

      assert.ok(
        Math.abs(rectA.width - 70) < 0.5 && Math.abs(rectB.width - 30) < 0.5,
        `Expected ~70/30 split after +20% resize, got ${rectA.width}/${rectB.width}`,
      )
      assert.ok(
        Math.abs(rectA.width + rectB.width - 100) < 0.01,
        'Resized pane widths must sum to 100%',
      )

      const maxRight = resizeSplit(layout, divPath, divIndex, 0.9 * unitScale)
      const maxRightRects = paneRects(maxRight)
      const minWidthRight = Math.min(...maxRightRects.map((r) => r.width))

      assert.ok(
        minWidthRight >= 15 - 1e-6,
        `Extreme +90% resize must clamp minimum pane fraction to >= 15%, got ${minWidthRight}%`,
      )

      const maxLeft = resizeSplit(layout, divPath, divIndex, -0.9 * unitScale)
      const maxLeftRects = paneRects(maxLeft)
      const minWidthLeft = Math.min(...maxLeftRects.map((r) => r.width))

      assert.ok(
        minWidthLeft >= 15 - 1e-6,
        `Extreme -90% resize must clamp minimum pane fraction to >= 15%, got ${minWidthLeft}%`,
      )

      const equalized = equalizeSplit(resized, divPath)
      const eqRects = paneRects(equalized)

      assert.ok(
        Math.abs(eqRects[0].width - 50) < 0.01 && Math.abs(eqRects[1].width - 50) < 0.01,
        `equalizeSplit must restore 50/50 widths, got ${eqRects[0].width}/${eqRects[1].width}`,
      )
      assert.equal(
        'weights' in equalized ? equalized.weights : undefined,
        undefined,
        'equalizeSplit must omit weights property when equalized',
      )

      // 3-child split: 2 dividers, resizing divider 0 leaves child 3 untouched, equalize restores thirds.
      const threeWay = { direction: 'row', children: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }
      const threeDivs = splitDividers(threeWay)

      assert.equal(threeDivs.length, 2, '3-child row layout must produce 2 dividers')
      const threeResized = resizeSplit(threeWay, [], 0, 0.1 * unitScale)
      const threeRects = paneRects(threeResized)
      const rc = threeRects.find((r) => r.id === 'c')!

      assert.ok(
        Math.abs(rc.width - 100 / 3) < 0.1,
        `Resizing divider 0 in 3-child split must keep child c at 33.33%, got ${rc.width}`,
      )
      assert.ok(
        Math.abs(threeRects.reduce((sum, r) => sum + r.width, 0) - 100) < 0.01,
        '3-child resized widths must sum to 100%',
      )
      const threeEq = equalizeSplit(threeResized, [])

      assert.equal(
        'weights' in threeEq ? threeEq.weights : undefined,
        undefined,
        'equalizeSplit on 3-child split must omit weights',
      )

      // Nested row-in-column split: outer column divider (path []) + inner row divider (path [1]).
      const nested = {
        direction: 'column',
        children: [{ id: 'top' }, { direction: 'row', children: [{ id: 'bl' }, { id: 'br' }] }],
      }
      const nestedDivs = splitDividers(nested)

      assert.equal(nestedDivs.length, 2, 'Nested row-in-column split must produce 2 dividers')
      const innerDiv = nestedDivs.find((d) => Array.isArray(d.path) && d.path.length === 1)!

      assert.ok(innerDiv, 'Nested layout must produce an inner divider with path [1]')
      const nestedResized = resizeSplit(
        nested,
        innerDiv.path as number[],
        innerDiv.index as number,
        0.15 * unitScale,
      )
      const nestedRects = paneRects(nestedResized)
      const rTop = nestedRects.find((r) => r.id === 'top')!
      const rBl = nestedRects.find((r) => r.id === 'bl')!
      const rBr = nestedRects.find((r) => r.id === 'br')!

      assert.ok(Math.abs(rTop.height - 50) < 0.01, 'Inner row resize must not change top height')
      assert.ok(
        Math.abs(rBl.width - 65) < 0.5 && Math.abs(rBr.width - 35) < 0.5,
        `Expected nested row 65/35 after +15% resize, got ${rBl.width}/${rBr.width}`,
      )
      const nestedEq = equalizeSplit(nestedResized, innerDiv.path as number[])
      const innerBranch = (nestedEq.children as Array<Record<string, unknown>>)[1]

      assert.equal(
        'weights' in innerBranch ? innerBranch.weights : undefined,
        undefined,
        'equalizeSplit on inner branch must omit inner weights',
      )
    })

    test('SplitDividers handles ArrowRight, ArrowLeft, Home, Enter, and 0 keyboard shortcuts', async () => {
      const paneRects = splitMod.paneRects as (
        layout: unknown,
      ) => Array<{ id: string; left: number; top: number; width: number; height: number }>

      let currentLayout: Record<string, unknown> = {
        direction: 'row',
        children: [{ id: 'left' }, { id: 'right' }],
      }

      function Harness() {
        const [layout, setLayout] = useState(currentLayout)

        currentLayout = layout

        return React.createElement(
          'div',
          { className: 'workspace-desk' },
          React.createElement(SplitDividers, {
            layout: layout as never,
            onLayoutChange: (next) => setLayout(next as Record<string, unknown>),
          }),
        )
      }

      const { host } = await mount(React.createElement(Harness))
      const sep = host.querySelector<HTMLElement>('[role="separator"]')

      assert.ok(sep, 'SplitDividers must render a [role="separator"]')

      const press = async (key: string) => {
        await act(async () => {
          sep.dispatchEvent(
            new dom.KeyboardEvent('keydown', {
              key,
              bubbles: true,
              cancelable: true,
            }) as unknown as Event,
          )
        })
      }

      await press('ArrowRight')
      assert.ok(
        Math.abs(paneRects(currentLayout)[0].width - 55) < 0.5,
        `ArrowRight must widen left pane to ~55%, got ${paneRects(currentLayout)[0].width}`,
      )

      await press('ArrowLeft')
      assert.ok(
        Math.abs(paneRects(currentLayout)[0].width - 50) < 0.5,
        `ArrowLeft must return left pane to ~50%, got ${paneRects(currentLayout)[0].width}`,
      )

      for (const eqKey of ['Home', 'Enter', '0']) {
        await press('ArrowRight')
        assert.ok(
          paneRects(currentLayout)[0].width > 52,
          `Pre-equalize ArrowRight before ${eqKey} must shift pane`,
        )
        await press(eqKey)
        assert.ok(
          Math.abs(paneRects(currentLayout)[0].width - 50) < 0.01,
          `${eqKey} must equalize split back to 50/50`,
        )
        assert.equal(
          'weights' in currentLayout ? currentLayout.weights : undefined,
          undefined,
          `${eqKey} equalize must omit weights`,
        )
      }
    })

    test('parseWindowSurface preserves valid split weights and rejects/drops invalid weights', () => {
      const pane = {
        sessionId: null,
        readOnly: false,
        teamId: 'team-1',
        mainPageOpen: false,
        dockOpen: false,
      }
      const valid = parseWindowSurface({
        layout: { direction: 'row', children: [{ id: 'a' }, { id: 'b' }], weights: [0.3, 0.7] },
        activeId: 'a',
        panes: { a: pane, b: pane },
      })

      assert.ok(valid, 'Valid WindowSurface with weights must parse')
      const weights = (valid.layout as { weights?: number[] }).weights

      assert.ok(
        Array.isArray(weights) && weights.length === 2,
        `parseWindowSurface must preserve validated layout.weights, got ${JSON.stringify(valid.layout)}`,
      )
      const ratio = weights[0] / (weights[0] + weights[1])

      assert.ok(Math.abs(ratio - 0.3) < 0.01, `Expected weight ratio ~0.3, got ${ratio}`)

      for (const badWeights of [
        [0.5],
        [0, 1],
        [Number.NaN, 1],
        [Number.POSITIVE_INFINITY, 1],
        [-0.2, 1.2],
        [0.3, 0.3, 0.4],
      ]) {
        const parsed = parseWindowSurface({
          layout: { direction: 'row', children: [{ id: 'a' }, { id: 'b' }], weights: badWeights },
          activeId: 'a',
          panes: { a: pane, b: pane },
        })

        if (parsed !== null) {
          const leaked = (parsed.layout as { weights?: unknown }).weights

          assert.equal(
            leaked,
            undefined,
            `Invalid weights ${JSON.stringify(badWeights)} must not leak into parsed layout`,
          )
        }
      }
    })
  })

  describe('Group 2 — WorkspaceSplits Active Ring, Zero opacity-50, Draggable Divider & Equalize (F18)', () => {
    function StubPane() {
      const pane = useWorkspacePane()
      const registerStore = pane?.registerStore
      const [store] = useState(() =>
        createWorkspaceStore({
          ...createWorkspaceState(),
          ...pane?.initialState,
          teamsKnown: true,
          teamScope: teamScopeOf('team-1'),
        }),
      )

      useEffect(() => registerStore?.(store), [registerStore, store])

      return React.createElement('div', { className: 'workspace-content-surface' }, pane?.paneId)
    }

    test('splits with Cmd/Ctrl+D, removes opacity-50 & square border, supports divider drag and double-click equalize', async () => {
      const { host } = await mount(
        React.createElement(WorkspaceSplits, {
          user: testUser,
          onUserUpdated: () => {},
          onLogout: async () => {},
          Pane: StubPane,
        }),
      )

      const isMac = /mac/i.test(navigator.platform || '')

      await act(async () => {
        window.dispatchEvent(
          new dom.KeyboardEvent('keydown', {
            key: 'd',
            code: 'KeyD',
            metaKey: isMac,
            ctrlKey: !isMac,
            bubbles: true,
            cancelable: true,
          }) as unknown as Event,
        )
      })

      const panes = [...host.querySelectorAll<HTMLElement>('[data-workspace-split-pane]')]

      assert.equal(panes.length, 2, 'Cmd/Ctrl+D must split workspace into 2 panes')
      assert.ok(
        panes.every((el) => el.getAttribute('data-split-multiple') === 'true'),
        'Both split panes must carry data-split-multiple="true"',
      )
      assert.equal(
        panes.filter((el) => el.getAttribute('data-pane-active') === 'true').length,
        1,
        'Exactly one split pane must be active',
      )

      for (const paneEl of panes) {
        assert.ok(
          !paneEl.className.includes('opacity-50'),
          `Split pane must not dim inactive panes with opacity-50: "${paneEl.className}"`,
        )
        assert.ok(
          !paneEl.className.includes('border-line-control'),
          `Split pane must not draw square outer border-line-control: "${paneEl.className}"`,
        )
      }

      const divider = host.querySelector<HTMLElement>('[role="separator"], [data-split-divider]')

      assert.ok(
        divider,
        'Split layout must render a draggable divider handle ([role="separator"] or [data-split-divider])',
      )

      const desk = host.querySelector<HTMLElement>('.workspace-desk') ?? host

      Object.defineProperty(desk, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          left: 0,
          top: 0,
          width: 1000,
          height: 600,
          right: 1000,
          bottom: 600,
          x: 0,
          y: 0,
          toJSON: () => {},
        }),
      })
      ;(divider as unknown as Record<string, unknown>).setPointerCapture = () => {}
      ;(divider as unknown as Record<string, unknown>).releasePointerCapture = () => {}

      await act(async () => {
        divider.dispatchEvent(
          new dom.PointerEvent('pointerdown', {
            clientX: 500,
            clientY: 300,
            button: 0,
            pointerId: 1,
            bubbles: true,
          }) as unknown as Event,
        )
      })
      await act(async () => {
        divider.dispatchEvent(
          new dom.PointerEvent('pointermove', {
            clientX: 650,
            clientY: 300,
            pointerId: 1,
            bubbles: true,
          }) as unknown as Event,
        )
      })
      await act(async () => {
        divider.dispatchEvent(
          new dom.PointerEvent('pointerup', {
            clientX: 650,
            clientY: 300,
            pointerId: 1,
            bubbles: true,
          }) as unknown as Event,
        )
      })

      if (Math.abs(Number.parseFloat(panes[0].style.width) - 50) < 0.5) {
        await act(async () => {
          divider.dispatchEvent(
            new dom.MouseEvent('mousedown', {
              clientX: 500,
              clientY: 300,
              button: 0,
              bubbles: true,
            }) as unknown as Event,
          )
        })
        await act(async () => {
          divider.dispatchEvent(
            new dom.MouseEvent('mousemove', {
              clientX: 650,
              clientY: 300,
              bubbles: true,
            }) as unknown as Event,
          )
        })
        await act(async () => {
          divider.dispatchEvent(
            new dom.MouseEvent('mouseup', {
              clientX: 650,
              clientY: 300,
              bubbles: true,
            }) as unknown as Event,
          )
        })
      }

      const movedWidth = Number.parseFloat(panes[0].style.width)

      assert.ok(
        Math.abs(movedWidth - 50) > 2,
        `Dragging split divider must resize panes away from 50%, got ${panes[0].style.width}`,
      )

      await act(async () => {
        divider.dispatchEvent(new dom.MouseEvent('dblclick', { bubbles: true }) as unknown as Event)
      })

      const eqLeft = Number.parseFloat(panes[0].style.width)
      const eqRight = Number.parseFloat(panes[1].style.width)

      assert.ok(
        Math.abs(eqLeft - 50) < 0.5,
        `Double-clicking divider must equalize left pane to ~50%, got ${panes[0].style.width}`,
      )
      assert.ok(
        Math.abs(eqRight - 50) < 0.5,
        `Double-clicking divider must equalize right pane to ~50%, got ${panes[1].style.width}`,
      )
    })
  })

  describe('Group 3 — SettingsPage Escape Key Guard (F21)', () => {
    test('ignores Escape when e.defaultPrevented is true and closes on un-prevented Escape', async () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      let closeCount = 0

      try {
        await mount(
          React.createElement(
            QueryClientProvider,
            { client: qc },
            React.createElement(SettingsPage, {
              onClose: () => {
                closeCount += 1
              },
              team: undefined,
              user: testUser,
              initialSection: '__test_noop__' as never,
              onUserUpdated: () => {},
              onTeamUpdated: () => {},
              onTeamRemoved: () => {},
              onSignOut: () => {},
            }),
          ),
        )

        const nestedEscapeConsumer = (e: Event) => {
          if ((e as KeyboardEvent).key === 'Escape') e.preventDefault()
        }

        window.addEventListener('keydown', nestedEscapeConsumer, true)
        try {
          await act(async () => {
            window.dispatchEvent(
              new dom.KeyboardEvent('keydown', {
                key: 'Escape',
                bubbles: true,
                cancelable: true,
              }) as unknown as Event,
            )
          })
        } finally {
          window.removeEventListener('keydown', nestedEscapeConsumer, true)
        }

        assert.equal(
          closeCount,
          0,
          'SettingsPage must NOT call onClose when Escape was already defaultPrevented by a nested overlay',
        )

        await act(async () => {
          window.dispatchEvent(
            new dom.KeyboardEvent('keydown', {
              key: 'Escape',
              bubbles: true,
              cancelable: true,
            }) as unknown as Event,
          )
        })

        assert.equal(closeCount, 1, 'SettingsPage must still close on un-prevented Escape')
      } finally {
        qc.clear()
      }
    })

    test('Escape inside a real Modal mounted over SettingsPage closes ONLY the Modal (C2-01)', async () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      let settingsClosed = 0
      let modalClosed = 0

      try {
        await mount(
          React.createElement(
            QueryClientProvider,
            { client: qc },
            React.createElement(SettingsPage, {
              onClose: () => {
                settingsClosed += 1
              },
              team: undefined,
              user: testUser,
              initialSection: '__test_noop__' as never,
              onUserUpdated: () => {},
              onTeamUpdated: () => {},
              onTeamRemoved: () => {},
              onSignOut: () => {},
            }),
            React.createElement(
              Modal,
              {
                open: true,
                title: 'Nested Settings Dialog',
                onClose: () => {
                  modalClosed += 1
                },
              },
              React.createElement('input', { 'aria-label': 'Field inside modal' }),
            ),
          ),
        )

        const input = document.body.querySelector<HTMLInputElement>(
          'input[aria-label="Field inside modal"]',
        )

        assert.ok(input, 'Modal child input must be mounted')

        await act(async () => {
          input.dispatchEvent(
            new dom.KeyboardEvent('keydown', {
              key: 'Escape',
              bubbles: true,
              cancelable: true,
            }) as unknown as Event,
          )
        })

        assert.equal(modalClosed, 1, 'Escape must close the open Modal')
        assert.equal(
          settingsClosed,
          0,
          'Escape handled by Modal must NOT bubble to close SettingsPage behind it',
        )
      } finally {
        qc.clear()
      }
    })

    test('Modal does not close on Escape when a nested child calls e.preventDefault() (C2-01)', async () => {
      let modalClosed = 0

      await mount(
        React.createElement(
          Modal,
          {
            open: true,
            title: 'Modal With Dropdown',
            onClose: () => {
              modalClosed += 1
            },
          },
          React.createElement('button', {
            type: 'button',
            'data-nested-esc': 'true',
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key === 'Escape') e.preventDefault()
            },
          }),
        ),
      )

      const nested = document.body.querySelector<HTMLButtonElement>('[data-nested-esc="true"]')

      assert.ok(nested, 'Nested Escape consumer must be mounted inside Modal')

      await act(async () => {
        nested.dispatchEvent(
          new dom.KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }) as unknown as Event,
        )
      })

      assert.equal(
        modalClosed,
        0,
        'useModalEscape must ignore Escape already defaultPrevented by a nested control',
      )
    })
  })

  describe('Group 4 — Modal Titlebar Drag Suspension & Raised Elevation (F21)', () => {
    test('toggles titlebar-drag-suspended class on documentElement and uses clean bg-surface-raised', async () => {
      assert.equal(
        document.documentElement.classList.contains('titlebar-drag-suspended'),
        false,
        'titlebar-drag-suspended should be absent before Modal opens',
      )

      const { rerender } = await mount(
        React.createElement(
          Modal,
          { open: true, title: 'Confirm', onClose: () => {} },
          React.createElement('p', null, 'Body'),
        ),
      )

      const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')

      assert.ok(dialog, 'Modal must render [role="dialog"]')
      assert.equal(
        document.documentElement.classList.contains('titlebar-drag-suspended'),
        true,
        'Open Modal must add titlebar-drag-suspended to document.documentElement',
      )
      assert.ok(
        dialog.className.includes('bg-surface-raised'),
        `Modal dialog panel must use bg-surface-raised, got "${dialog.className}"`,
      )
      assert.ok(
        !dialog.className.includes('bg-surface-sheet'),
        'Modal dialog panel must not use flat bg-surface-sheet',
      )
      for (const legacy of [
        'rgb(208,206,212)',
        'rgb(15,14,17)',
        'rgb(101,97,107)',
        'rgb(126,122,133)',
      ]) {
        assert.ok(
          !dialog.outerHTML.includes(legacy),
          `Modal must not contain legacy RGB literal ${legacy}`,
        )
      }

      await rerender(
        React.createElement(
          Modal,
          { open: false, title: 'Confirm', onClose: () => {} },
          React.createElement('p', null, 'Body'),
        ),
      )

      assert.equal(
        document.documentElement.classList.contains('titlebar-drag-suspended'),
        false,
        'Closed Modal must remove titlebar-drag-suspended from document.documentElement',
      )
    })
  })

  describe('Group 5 — ChatContextStatus Stub Removal (F20)', () => {
    test('returns null / empty DOM when no real context usage data is available', async () => {
      const { host } = await mount(React.createElement(ChatContextStatus))

      assert.equal(
        host.innerHTML,
        '',
        `ChatContextStatus must render null when no data is available, got "${host.innerHTML}"`,
      )
      assert.ok(
        !host.textContent?.includes('Context usage unavailable'),
        'ChatContextStatus must not render the static "Context usage unavailable" stub',
      )
    })

    test('handles numeric boundary values and clamps overflow to 100%', async () => {
      const invalidCases = [
        { usedTokens: Number.NaN, limitTokens: 100_000 },
        { usedTokens: -1, limitTokens: 100_000 },
        { usedTokens: 0, limitTokens: 0 },
        { usedTokens: Number.POSITIVE_INFINITY, limitTokens: 100_000 },
        { usedTokens: 50_000, limitTokens: Number.POSITIVE_INFINITY },
      ]

      for (const usage of invalidCases) {
        const { host, unmount } = await mount(React.createElement(ChatContextStatus, { usage }))

        assert.equal(host.innerHTML, '', `Invalid usage ${JSON.stringify(usage)} must render empty`)
        await unmount()
      }

      const validCases: Array<{
        usage: { usedTokens: number; limitTokens: number }
        text: string
      }> = [
        { usage: { usedTokens: 0, limitTokens: 100_000 }, text: '0%' },
        { usage: { usedTokens: 50_000, limitTokens: 100_000 }, text: '50%' },
        { usage: { usedTokens: 150_000, limitTokens: 100_000 }, text: '100%' },
      ]

      for (const { usage, text } of validCases) {
        const { host, unmount } = await mount(React.createElement(ChatContextStatus, { usage }))

        assert.ok(
          host.textContent?.includes(text),
          `Usage ${JSON.stringify(usage)} must render "${text}", got "${host.textContent}"`,
        )
        await unmount()
      }
    })
  })

  describe('Group 6 — JumpToLatestButton Dynamic Offset, Visibility Transition & Hover Fix (F16, F20, F23)', () => {
    test('applies dynamic bottomOffset, avoids hover:bg-state-hover, supports motion-reduce and visible toggle', async () => {
      let clicks = 0
      const { host, rerender } = await mount(
        React.createElement(JumpToLatestButton as React.ComponentType<Record<string, unknown>>, {
          unseen: 3,
          onClick: () => {
            clicks += 1
          },
          visible: true,
          bottomOffset: 48,
        }),
      )

      const btn = host.querySelector<HTMLButtonElement>('button')

      assert.ok(btn, 'JumpToLatestButton must render a <button>')
      assert.ok(btn.textContent?.includes('3'), 'JumpToLatestButton must display unseen count')

      await act(async () => {
        btn.click()
      })
      assert.equal(clicks, 1, 'Clicking JumpToLatestButton must invoke onClick')

      assert.ok(
        !btn.className.includes('hover:bg-state-hover'),
        `JumpToLatestButton must not use disappearing hover:bg-state-hover: "${btn.className}"`,
      )
      const appliedBottom =
        btn.style.bottom || (host.firstElementChild as HTMLElement | null)?.style.bottom || ''

      assert.match(
        appliedBottom,
        /48px|60px/,
        `JumpToLatestButton must apply bottomOffset (48px) to style.bottom, got "${appliedBottom}"`,
      )
      assert.ok(
        btn.className.includes('motion-reduce:transition-none'),
        'JumpToLatestButton must include motion-reduce:transition-none',
      )

      await rerender(
        React.createElement(JumpToLatestButton as React.ComponentType<Record<string, unknown>>, {
          unseen: 3,
          onClick: () => {},
          visible: false,
          bottomOffset: 48,
        }),
      )

      const hiddenBtn = host.querySelector<HTMLButtonElement>('button')
      const isHiddenState =
        hiddenBtn === null ||
        hiddenBtn.className.includes('opacity-0') ||
        hiddenBtn.className.includes('pointer-events-none') ||
        hiddenBtn.getAttribute('aria-hidden') === 'true' ||
        hiddenBtn.tabIndex === -1

      assert.equal(
        isHiddenState,
        true,
        'JumpToLatestButton with visible={false} must transition to hidden/non-interactive state',
      )
    })
  })

  describe('Group 7 — ToolRunView .t-turn-fold Animation Without Unmounting Children (F23)', () => {
    test('uses .t-turn-fold + is-open and toggles inert/aria-hidden while keeping children mounted', async () => {
      let mountCount = 0

      function StatefulChild() {
        useEffect(() => {
          mountCount += 1
        }, [])

        return React.createElement('span', { 'data-tool-child': 'ok' }, 'detail')
      }

      const doneToolPart = {
        type: 'tool-call',
        toolCallId: 'tc-1',
        toolName: 'bash',
        state: 'output-available',
        input: { command: 'echo hi' },
        output: { stdout: 'hi' },
        startedAt: 100,
        finishedAt: 500,
      }

      const { host } = await mount(
        React.createElement(ToolRunView, {
          parts: [doneToolPart as never],
          now: 1000,
          items: [{ index: 0, node: React.createElement(StatefulChild) }],
        }),
      )

      const toggle = host.querySelector<HTMLButtonElement>('[data-chat-fold-toggle]')
      const fold = host.querySelector<HTMLElement>('.t-turn-fold')

      assert.ok(toggle, 'ToolRunView must render [data-chat-fold-toggle]')
      assert.equal(toggle.getAttribute('aria-expanded'), 'false')
      assert.ok(fold, 'ToolRunView must wrap body in .t-turn-fold container')
      assert.equal(fold.classList.contains('is-open'), false)
      assert.equal(
        fold.classList.contains('hidden'),
        false,
        '.t-turn-fold must not use Tailwind hidden',
      )
      assert.equal(fold.getAttribute('aria-hidden'), 'true')
      assert.ok(
        fold.hasAttribute('inert') || fold.inert === true,
        'Closed .t-turn-fold must be inert',
      )
      assert.equal(mountCount, 1, 'Folded child must stay mounted on initial render')
      assert.ok(host.querySelector('[data-tool-child="ok"]'), 'Child DOM must remain mounted')

      await act(async () => {
        toggle.dispatchEvent(
          new dom.MouseEvent('click', { bubbles: true, detail: 0 }) as unknown as Event,
        )
      })

      assert.equal(toggle.getAttribute('aria-expanded'), 'true')
      assert.equal(
        fold.classList.contains('is-open'),
        true,
        'Opened .t-turn-fold must have is-open',
      )
      assert.ok(
        fold.getAttribute('aria-hidden') === 'false' || fold.getAttribute('aria-hidden') === null,
        'Opened .t-turn-fold must clear aria-hidden',
      )
      assert.equal(Boolean(fold.inert), false, 'Opened .t-turn-fold must clear inert')
      assert.equal(mountCount, 1, 'Opening fold must not remount children')

      await act(async () => {
        toggle.dispatchEvent(
          new dom.MouseEvent('click', { bubbles: true, detail: 0 }) as unknown as Event,
        )
      })

      assert.equal(fold.classList.contains('is-open'), false)
      assert.equal(fold.getAttribute('aria-hidden'), 'true')
      assert.ok(fold.hasAttribute('inert') || fold.inert === true)
      assert.equal(mountCount, 1, 'Closing fold must keep children mounted')
    })
  })

  describe('Group 8 — ComposerTools Narrow Overflow Trigger (F20)', () => {
    test('keeps all tools visible when wide, exposes overflow trigger when narrow, and invokes collapsed control on click', async () => {
      let accessClicks = 0
      const { host } = await mount(
        React.createElement(
          ComposerTools,
          null,
          React.createElement('button', { type: 'button', 'aria-label': 'Attach' }, 'Attach'),
          React.createElement(
            'button',
            { type: 'button', 'aria-label': 'Credentials' },
            'Credentials',
          ),
          React.createElement(
            'button',
            {
              type: 'button',
              'aria-label': 'Access',
              onClick: () => {
                accessClicks += 1
              },
            },
            'Access',
          ),
          React.createElement(
            'button',
            { type: 'button', 'aria-label': 'Runtime', 'data-keep': '' },
            'Runtime',
          ),
        ),
      )

      const originalButtons = ['Attach', 'Credentials', 'Access', 'Runtime']
        .map((label) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`))
        .filter((btn): btn is HTMLButtonElement => btn !== null)

      assert.equal(originalButtons.length, 4)
      let currentTops = [0, 0, 0, 0]

      for (let i = 0; i < originalButtons.length; i += 1) {
        const idx = i

        Object.defineProperty(originalButtons[idx], 'offsetHeight', {
          configurable: true,
          get: () => 28,
        })
        Object.defineProperty(originalButtons[idx], 'offsetTop', {
          configurable: true,
          get: () => currentTops[idx],
        })
      }

      await act(async () => {
        triggerResizeObservers()
      })

      for (const btn of originalButtons) {
        assert.notEqual(btn.style.display, 'none', 'Wide ComposerTools must not hide controls')
        assert.equal(Boolean(btn.inert), false, 'Wide ComposerTools must not mark controls inert')
      }

      currentTops = [0, 0, 40, 40]
      await act(async () => {
        triggerResizeObservers()
      })

      const collapsed = originalButtons.filter(
        (btn) =>
          btn.style.display === 'none' ||
          btn.inert === true ||
          btn.hidden ||
          btn.classList.contains('hidden'),
      )

      assert.ok(collapsed.length >= 1, 'Narrow ComposerTools must collapse wrapped controls')

      const allButtons = [...host.querySelectorAll<HTMLButtonElement>('button')]
      const overflowTrigger = allButtons.find(
        (btn) =>
          !originalButtons.includes(btn) &&
          !btn.hidden &&
          btn.style.display !== 'none' &&
          !btn.classList.contains('hidden') &&
          !btn.inert &&
          (btn.hasAttribute('data-composer-overflow') ||
            /more|overflow|tools/i.test(
              `${btn.getAttribute('aria-label') ?? ''} ${btn.getAttribute('title') ?? ''}`,
            ) ||
            btn.querySelector('svg') !== null),
      )

      assert.ok(
        overflowTrigger,
        `Narrow ComposerTools must reveal a visible overflow ⋯ trigger button when tools collapse (total buttons: ${allButtons.length})`,
      )

      await act(async () => {
        overflowTrigger.click()
      })

      const menuItems = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      const accessMenuItem = menuItems.find((el) => el.textContent?.trim() === 'Access')

      assert.ok(
        accessMenuItem,
        `Clicking overflow trigger must display collapsed "Access" control in menu (found: ${menuItems.map((m) => m.textContent?.trim()).join(', ')})`,
      )

      await act(async () => {
        accessMenuItem.click()
        await new Promise((resolve) => setTimeout(resolve, 40))
      })

      assert.equal(
        accessClicks,
        1,
        'Clicking collapsed control in ComposerTools overflow menu must invoke its underlying onClick handler',
      )
    })
  })

  describe('Group 9 — Streaming Re-Render Stability Contracts (F12, F23)', () => {
    test('9.1 AssistantMessage is memoized and PanelConversationPage keeps ConnectCardContext stable across streaming chunks', async () => {
      assert.equal(
        (AssistantMessage as unknown as { $$typeof?: symbol }).$$typeof,
        Symbol.for('react.memo'),
        'AssistantMessage must stay wrapped in React.memo',
      )

      connectCardValues.length = 0
      connectCardConsumerRenders = 0

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const noop = () => {}
      const asyncNoop = async () => false
      const openQuestions: unknown[] = []
      const credentialSelector = {
        options: { accounts: [], clusters: [], clouds: [] },
        selected: {},
        onChange: noop,
      }
      const bypassBySession = {}

      const makeTab = (streamText: string) => ({
        id: 'tab-1',
        sessionId: 'sess-1',
        title: 'Stream test',
        messages: [
          { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Hello' }] },
          { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: streamText }] },
        ],
        streaming: true,
        readOnly: false,
        foreign: false,
        unsaved: false,
        queued: [],
        timelineEvents: [],
      })

      const makeCtx = (tab: ReturnType<typeof makeTab>) =>
        ({
          variant: 'page',
          visible: true,
          showingConversationPage: true,
          isSidebarMode: false,
          isTeamAdmin: false,
          teamId: 'team-1',
          url: 'https://app.example.test/',
          hideTranscript: false,
          switchingConversation: false,
          activeTab: tab,
          tabs: [tab],
          openQuestions,
          bypassBySession,
          conversationCredentialSelector: credentialSelector,
          visibleConversationCredentialSelector: credentialSelector,
          authorizationContextValue: undefined,
          activePlanCanAct: false,
          focusComposerOnOpen: false,
          pendingPromptReady: null,
          openingConversation: null,
          conversationDropRef: { current: null },
          dockCurrentSession: noop,
          forkConversation: async () => {},
          onDockToSidebar: undefined,
          handleMessageFeedback: noop,
          loadEarlierMessages: async () => {},
          onOpenNuphosLink: () => false,
          onOpenAgentSettings: noop,
          onPromptConsumed: noop,
          removeQueued: asyncNoop,
          moveQueuedUp: async () => {},
          retractLatest: asyncNoop,
          steerQueued: async () => {},
          resumePermissionTurn: noop,
          selectBypassMode: noop,
          sendInActive: noop,
          stopActive: noop,
          startNewChat: noop,
          runtimeInstances: [],
          runtimeById: new Map(),
          selectedRuntimeId: undefined,
          onSelectRuntime: noop,
          onRefreshRuntimes: noop,
          defaultProvider: 'claude',
        }) as never

      try {
        const tab1 = makeTab('Chunk 1')
        const { rerender } = await mount(
          React.createElement(
            QueryClientProvider,
            { client: qc },
            React.createElement(PanelConversationPage, { c: makeCtx(tab1) }),
          ),
        )

        const rendersAfterMount = connectCardConsumerRenders
        const valueAfterMount = connectCardValues[connectCardValues.length - 1]
        const tab2 = makeTab('Chunk 1 + Chunk 2')

        await rerender(
          React.createElement(
            QueryClientProvider,
            { client: qc },
            React.createElement(PanelConversationPage, { c: makeCtx(tab2) }),
          ),
        )

        assert.ok(connectCardValues.length >= 1, 'ConnectCardSpy must receive ConnectCardContext')
        assert.equal(
          connectCardConsumerRenders,
          rendersAfterMount,
          `ConnectCardContext consumer re-rendered ${connectCardConsumerRenders - rendersAfterMount} extra time(s) across a streaming chunk (expected 0)`,
        )
        assert.equal(
          Object.is(valueAfterMount, connectCardValues[connectCardValues.length - 1]),
          true,
          'ConnectCardContext.Provider value must remain referentially identical across streaming chunks',
        )
      } finally {
        qc.clear()
      }
    })

    test('9.2 DecisionCardsProvider preserves Map identities when streaming appends text with no decision card changes', async () => {
      let renders = 0
      const DecisionSpy = memo(function DecisionSpy() {
        useContext(DecisionAnswersContext)
        useContext(AskedCardsContext)
        renders += 1

        return React.createElement('span', null, String(renders))
      })

      const msg1 = [
        { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Run checks' }] },
        { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'Working...' }] },
      ]
      const msg2 = [
        msg1[0],
        { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'Working... still going' }] },
      ]

      const { rerender } = await mount(
        React.createElement(
          DecisionCardsProvider,
          { messages: msg1 as never },
          React.createElement(DecisionSpy),
        ),
      )

      await rerender(
        React.createElement(
          DecisionCardsProvider,
          { messages: msg2 as never },
          React.createElement(DecisionSpy),
        ),
      )

      assert.equal(
        renders,
        1,
        `DecisionCardsProvider re-rendered consumer ${renders} times on pure text streaming (expected 1)`,
      )
    })

    test('9.3 MessageResponse hoists STREAMDOWN_CONTROLS with stable reference across renders', async () => {
      streamdownControlsLog.length = 0
      const { rerender } = await mount(
        React.createElement(MessageResponse, { streaming: true }, 'Chunk 1'),
      )

      await rerender(React.createElement(MessageResponse, { streaming: true }, 'Chunk 1 + Chunk 2'))

      assert.ok(
        streamdownControlsLog.length >= 2,
        `Expected >= 2 Streamdown renders, got ${streamdownControlsLog.length}`,
      )
      assert.ok(
        streamdownControlsLog[0] && typeof streamdownControlsLog[0] === 'object',
        `MessageResponse must pass a non-null controls object to <Streamdown>, got ${String(streamdownControlsLog[0])}`,
      )
      assert.equal(
        streamdownControlsLog[0],
        streamdownControlsLog[1],
        'MessageResponse must pass a hoisted stable STREAMDOWN_CONTROLS reference to <Streamdown>',
      )
    })

    test('9.4 SidebarNavItem is wrapped in React.memo and renders WCAG AA text-tertiary timestamps', async () => {
      assert.equal(
        (SidebarNavItem as unknown as { $$typeof?: symbol }).$$typeof,
        Symbol.for('react.memo'),
        'SidebarNavItem must be wrapped in React.memo',
      )

      const { host } = await mount(
        React.createElement(SidebarNavItem, {
          icon: null,
          label: 'Bot',
          active: false,
          onClick: () => {},
          twoLine: true,
          preview: 'Hello',
          time: '2m',
        }),
      )

      const timeEl = [...host.querySelectorAll('span')].find((el) => el.textContent === '2m')

      assert.ok(timeEl, 'SidebarNavItem must render timestamp span "2m"')
      assert.ok(
        !timeEl.className.includes('text-primary/[.28]'),
        `SidebarNavItem timestamp must not use low-contrast text-primary/[.28]: "${timeEl.className}"`,
      )
      assert.ok(
        timeEl.className.includes('text-tertiary'),
        `SidebarNavItem timestamp must use WCAG AA text-tertiary: "${timeEl.className}"`,
      )

      // Real memo bailout: nestItems preserves identical trail/hidden refs for 9/9 unchanged siblings
      // so SidebarSectionRow skips re-rendering them when sibling 0 updates during streaming (C2-04).
      const labelReads = Array.from({ length: 10 }, () => 0)
      const makeSibling = (idx: number, preview: string) => ({
        key: `agent-session:s-${String(idx)}`,
        enabled: true,
        preview,
        time: '1m',
        get label() {
          labelReads[idx] += 1

          return `Session ${String(idx)}`
        },
      })

      const items1 = Array.from({ length: 10 }, (_, idx) => makeSibling(idx, 'idle'))
      const items2 = [makeSibling(0, 'streaming token'), ...items1.slice(1)]
      const nested1 = nestItems(items1)
      const nested2 = nestItems(items2)

      for (let i = 1; i < 10; i += 1) {
        assert.equal(
          Object.is(nested1[i].trail, nested2[i].trail),
          true,
          `nestItems must preserve stable trail reference for unchanged sibling ${i}`,
        )
        assert.equal(
          Object.is(nested1[i].hidden, nested2[i].hidden),
          true,
          `nestItems must preserve stable hidden reference for unchanged sibling ${i}`,
        )
      }

      const scope = { kind: 'team', teamId: 'team-1' } as never
      const noop = () => {}
      const renderList = (rows: typeof nested1) =>
        React.createElement(
          'div',
          null,
          rows.map((entry) =>
            React.createElement(SidebarSectionRow, {
              key: entry.item.key,
              item: entry.item as never,
              trail: entry.trail,
              hasChildren: entry.hasChildren,
              hidden: entry.hidden as never,
              sectionTitle: 'Chats',
              scope,
              active: '',
              teamView: true,
              newChatActive: false,
              archiving: false,
              favorited: false,
              canFavoriteItem: false,
              folded: false,
              onToggleFavorite: noop,
              onToggleGroup: noop,
              onItemMenu: noop,
              onSelect: noop,
            }),
          ),
        )

      const { rerender } = await mount(renderList(nested1))
      const readsAfterMount = [...labelReads]

      await rerender(renderList(nested2))

      assert.ok(
        labelReads[0] > readsAfterMount[0],
        'Updated sibling 0 must re-render when its item reference changes',
      )
      for (let i = 1; i < 10; i += 1) {
        assert.equal(
          labelReads[i],
          readsAfterMount[i],
          `Unchanged sibling ${i} re-rendered despite React.memo (reads ${readsAfterMount[i]} -> ${labelReads[i]})`,
        )
      }
    })

    test('9.5 ChannelMessage is wrapped in React.memo and skips re-rendering existing messages on append', async () => {
      assert.equal(
        (ChannelMessage as unknown as { $$typeof?: symbol }).$$typeof,
        Symbol.for('react.memo'),
        'ChannelMessage must be wrapped in React.memo',
      )

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const partsReads: Record<string, number> = { m1: 0, m2: 0, m3: 0 }
      const makeChannelMsg = (id: string, text: string, iso: string) => {
        const parts = [{ type: 'text', text }]

        return {
          id,
          role: 'user',
          createdAt: iso,
          metadata: JSON.stringify({
            sender: { type: 'user', id: 'user-tier3-1', displayName: 'Mexerica Tester' },
            sentAt: iso,
          }),
          get parts() {
            partsReads[id] += 1

            return parts
          },
        }
      }

      const m1 = makeChannelMsg('m1', 'First message', '2026-12-07T08:00:00.000Z')
      const m2 = makeChannelMsg('m2', 'Second message', '2026-12-07T08:00:05.000Z')
      const m3 = makeChannelMsg('m3', 'Third message', '2026-12-07T08:00:10.000Z')
      const emptyEvents: never[] = []
      const emptyAgents: never[] = []
      const emptyExtra: never[] = []
      const onOpenBot = () => {}
      const onReply = () => {}

      try {
        const { rerender } = await mount(
          React.createElement(
            QueryClientProvider,
            { client: qc },
            React.createElement(ChannelMessages, {
              messages: [m1, m2] as never,
              events: emptyEvents,
              agents: emptyAgents,
              viewerId: 'user-tier3-1',
              teamId: 'team-1',
              channelId: 'chan-1',
              onOpenBot,
              onReply,
              extraRows: emptyExtra,
            }),
          ),
        )

        const m1ReadsBefore = partsReads.m1
        const m2ReadsBefore = partsReads.m2

        assert.ok(m1ReadsBefore > 0 && m2ReadsBefore > 0, 'Initial messages must render')

        await rerender(
          React.createElement(
            QueryClientProvider,
            { client: qc },
            React.createElement(ChannelMessages, {
              messages: [m1, m2, m3] as never,
              events: emptyEvents,
              agents: emptyAgents,
              viewerId: 'user-tier3-1',
              teamId: 'team-1',
              channelId: 'chan-1',
              onOpenBot,
              onReply,
              extraRows: emptyExtra,
            }),
          ),
        )

        assert.equal(
          partsReads.m1,
          m1ReadsBefore,
          `Existing message m1 re-rendered on append (${m1ReadsBefore} -> ${partsReads.m1})`,
        )
        assert.equal(
          partsReads.m2,
          m2ReadsBefore,
          `Existing message m2 re-rendered on append (${m2ReadsBefore} -> ${partsReads.m2})`,
        )
        assert.ok(partsReads.m3 > 0, 'Appended message m3 must render')
      } finally {
        qc.clear()
      }
    })
  })
})
