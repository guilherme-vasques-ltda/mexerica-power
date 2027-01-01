import assert from 'node:assert/strict'

import { afterEach, jest, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { INLINE_VISIBLE_LIMIT, OUTPUT_PREVIEW_LIMIT } from './backgroundWorkModel'

import type { AgentConversation } from '../../api/agent-types'
import type { Tab } from '../../components/agent/panel/model'
import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { Root } from 'react-dom/client'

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

let mockSessions: AgentConversation[] = []
let mockRuntimeStates = new Map<string, RuntimeExecution>()

mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: mockSessions }),
}))
mock.module('../../lib/agentRuntimeStates', () => ({
  useAgentRuntimeStates: () => mockRuntimeStates,
}))
mock.module('../../components/agent/AgentAvatar', () => ({
  AgentAvatar: ({ agentId }: { agentId: string }) => <span data-testid={`avatar-${agentId}`} />,
}))
mock.module('../berga/BergaSpeech', () => ({
  BergaTyping: ({ className, children }: { className?: string; children: React.ReactNode }) => (
    <div data-testid="berga-typing" className={className}>
      {children}
    </div>
  ),
}))

const { InlineBackgroundWork } = await import('./InlineBackgroundWork')
const { setActivityDetailLevel } = await import('../activity-detail/preference')
const { setWaitingTipsEnabled } = await import('../waiting-tip/preference')
const { TIP_DELAY_MS } = await import('../waiting-tip/WaitingTipLine')

const NOW = Date.now()

const makeTab = (runtimeState?: RuntimeExecution): Tab =>
  ({
    sessionId: 'parent-1',
    title: 'Main chat',
    messages: [],
    runtimeState,
  }) as unknown as Tab

const makeRuntime = (overrides: Partial<RuntimeExecution> = {}): RuntimeExecution =>
  ({
    schemaVersion: 2,
    state: 'idle',
    phase: 'idle',
    epoch: 'e1',
    providerEpoch: 'p1',
    ...overrides,
  }) as RuntimeExecution

const makeConversation = (overrides: Partial<AgentConversation> = {}): AgentConversation =>
  ({
    sessionId: 'child-1',
    parentSessionId: 'parent-1',
    title: 'Sub-task',
    createdAt: new Date(NOW - 90_000).toISOString(),
    lastActiveAt: new Date(NOW - 5_000).toISOString(),
    ...overrides,
  }) as AgentConversation

let activeRoot: Root | null = null
let activeHost: HTMLDivElement | null = null

async function renderNode(node: React.ReactElement) {
  activeHost = dom.document.createElement('div') as unknown as HTMLDivElement
  dom.document.body.appendChild(activeHost as unknown as Node)
  activeRoot = createRoot(activeHost)
  await act(async () => {
    activeRoot?.render(node)
  })

  return activeHost
}

afterEach(async () => {
  mockSessions = []
  mockRuntimeStates = new Map()
  if (activeRoot) {
    await act(async () => {
      activeRoot?.unmount()
    })
    activeRoot = null
  }
  activeHost?.remove()
  activeHost = null
})

test('renders plain status line without expandable trigger when there are no background tasks', async () => {
  const host = await renderNode(
    <InlineBackgroundWork
      tab={makeTab(makeRuntime({ state: 'active', phase: 'executing' }))}
      teamId="team-1"
      statusLabel="Working…"
      sendingFeedback={false}
      now={NOW}
    />,
  )

  assert.ok(host.textContent?.includes('Working…'))
  assert.ok(host.querySelector('[data-motion="working"]'))
  assert.equal(host.querySelector('button[aria-expanded]'), null)
  assert.equal(host.querySelector('[role="region"]'), null)
})

test('expands inline, lists active and recent done sub-tasks, avoids NaN, and opens sub-task link', async () => {
  mockSessions = [
    makeConversation({ sessionId: 'sub-run', title: 'Audit logs' }),
    makeConversation({
      sessionId: 'sub-done',
      title: 'Check build',
      createdAt: 'invalid-date',
      lastActiveAt: new Date(NOW - 60_000).toISOString(),
      taskReport: { status: 'done', at: new Date(NOW - 60_000).toISOString() },
    }),
  ]
  mockRuntimeStates = new Map([
    ['sub-run', makeRuntime({ state: 'active', phase: 'executing' })],
    ['sub-done', makeRuntime({ state: 'idle', phase: 'idle' })],
  ])

  const openedUrls: string[] = []
  const host = await renderNode(
    <InlineBackgroundWork
      tab={makeTab(makeRuntime({ state: 'active', phase: 'executing' }))}
      teamId="team-1"
      statusLabel="Thinking…"
      sendingFeedback={false}
      now={NOW}
      onOpenNuphosLink={(url) => openedUrls.push(url)}
    />,
  )

  const trigger = host.querySelector('button[aria-expanded]') as HTMLButtonElement

  assert.ok(trigger)
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(trigger.querySelector('button, a'), null)
  assert.ok(trigger.textContent?.includes('1 running · 1 done'))

  await act(async () => {
    trigger.click()
  })

  assert.equal(trigger.getAttribute('aria-expanded'), 'true')
  const panelId = trigger.getAttribute('aria-controls')

  assert.ok(panelId)
  const region = host.querySelector(`#${CSS.escape(panelId)}`) as HTMLElement

  assert.ok(region)
  assert.equal(region.getAttribute('role'), 'region')
  assert.ok(region.className.includes('max-h-72'))
  assert.ok(region.className.includes('overflow-y-auto'))
  assert.ok(region.textContent?.includes('Audit logs'))
  assert.ok(region.textContent?.includes('Check build'))
  assert.equal(region.textContent?.includes('NaN'), false)

  const openBtn = region.querySelector(
    'button[aria-label="Open job: Audit logs"]',
  ) as HTMLButtonElement

  assert.ok(openBtn)
  await act(async () => {
    openBtn.click()
  })
  assert.equal(openedUrls.length, 1)
  assert.ok(openedUrls[0].includes('sub-run'))

  // Pressing Escape closes the panel and returns focus to the trigger.
  await act(async () => {
    region.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
      }) as unknown as KeyboardEvent,
    )
  })
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(host.querySelector('[role="region"]'), null)
  assert.equal(dom.document.activeElement, trigger)
  // Live region stays outside the trigger button.
  assert.equal(trigger.querySelector('[role="status"]'), null)
  assert.ok(host.querySelector('[role="status"]'))
})

test('a sub-task at rest with no record reads Unconfirmed, not Done', async () => {
  mockSessions = [
    makeConversation({ sessionId: 'sub-run', title: 'Audit logs' }),
    makeConversation({ sessionId: 'sub-rest', title: 'Check build' }),
  ]
  mockRuntimeStates = new Map([
    ['sub-run', makeRuntime({ state: 'active', phase: 'executing' })],
    ['sub-rest', makeRuntime({ state: 'idle', phase: 'idle' })],
  ])
  const host = await renderNode(
    <InlineBackgroundWork
      tab={makeTab()}
      teamId="team-1"
      statusLabel="Thinking…"
      sendingFeedback={false}
      now={NOW}
    />,
  )
  const trigger = host.querySelector('button[aria-expanded]') as HTMLButtonElement

  assert.equal(trigger.textContent?.includes('done'), false)
  await act(async () => {
    trigger.click()
  })
  const row = host.querySelector('[data-bg-item="subtask:sub-rest"]')

  assert.ok(row?.textContent?.includes('Unconfirmed'))
  assert.equal(row?.textContent?.includes('Done'), false)
})

test('lazy-loads long command output truncated with toggle to show full output', async () => {
  const longOutput = `HEAD-${'a'.repeat(OUTPUT_PREVIEW_LIMIT)}-TAIL`
  const tab = makeTab(
    makeRuntime({
      tools: [
        {
          id: 'cmd-1',
          terminal: {
            status: 'running',
            terminalId: 'term-1',
            command: 'npm run watch',
            output: longOutput,
          },
        } as never,
      ],
    }),
  )

  const host = await renderNode(
    <InlineBackgroundWork
      tab={tab}
      teamId="team-1"
      statusLabel="Working…"
      sendingFeedback={false}
      now={NOW}
    />,
  )

  const trigger = host.querySelector('button[aria-expanded]') as HTMLButtonElement

  await act(async () => {
    trigger.click()
  })

  // Output is not rendered until the command row itself is expanded.
  assert.equal(host.querySelector('pre'), null)

  const cmdButton = host.querySelector(
    '[data-bg-item="command:cmd-1"] button[aria-expanded]',
  ) as HTMLButtonElement

  assert.ok(cmdButton)
  await act(async () => {
    cmdButton.click()
  })

  const pre = host.querySelector('pre')

  assert.ok(pre)
  assert.equal(pre.textContent?.includes('-TAIL'), false)

  const toggleFull = [...host.querySelectorAll('button')].find(
    (btn) => btn.textContent === 'Show full output',
  ) as HTMLButtonElement

  assert.ok(toggleFull)
  await act(async () => {
    toggleFull.click()
  })
  assert.equal(host.querySelector('pre')?.textContent?.includes('-TAIL'), true)
})

test('limits initially visible rows and expands with Show more / Show less', async () => {
  mockSessions = Array.from({ length: INLINE_VISIBLE_LIMIT + 3 }, (_, index) =>
    makeConversation({
      sessionId: `sub-${String(index)}`,
      title: `Task ${String(index)}`,
      lastActiveAt: new Date(NOW - index * 1000).toISOString(),
    }),
  )
  mockRuntimeStates = new Map(
    mockSessions.map((session) => [
      session.sessionId,
      makeRuntime({ state: 'active', phase: 'executing' }),
    ]),
  )

  const host = await renderNode(
    <InlineBackgroundWork
      tab={makeTab(makeRuntime({ state: 'active', phase: 'executing' }))}
      teamId="team-1"
      statusLabel="Working…"
      sendingFeedback={false}
      now={NOW}
    />,
  )

  await act(async () => {
    ;(host.querySelector('button[aria-expanded]') as HTMLButtonElement).click()
  })

  assert.equal(host.querySelectorAll('[data-bg-item]').length, INLINE_VISIBLE_LIMIT)
  const showMore = [...host.querySelectorAll('button')].find(
    (btn) => btn.textContent === 'Show 3 more',
  ) as HTMLButtonElement

  assert.ok(showMore)

  await act(async () => {
    showMore.click()
  })
  assert.equal(host.querySelectorAll('[data-bg-item]').length, INLINE_VISIBLE_LIMIT + 3)

  const showLess = [...host.querySelectorAll('button')].find(
    (btn) => btn.textContent === 'Show less',
  ) as HTMLButtonElement

  assert.ok(showLess)
  await act(async () => {
    showLess.click()
  })
  assert.equal(host.querySelectorAll('[data-bg-item]').length, INLINE_VISIBLE_LIMIT)
})

test('renders nothing when idle with only recently done sub-tasks', async () => {
  mockSessions = [
    makeConversation({
      sessionId: 'sub-done-only',
      title: 'Finished worker',
      createdAt: new Date(NOW - 30_000).toISOString(),
      lastActiveAt: new Date(NOW - 10_000).toISOString(),
    }),
  ]
  mockRuntimeStates = new Map([['sub-done-only', makeRuntime({ state: 'idle', phase: 'idle' })]])

  const host = await renderNode(
    <InlineBackgroundWork
      tab={makeTab(makeRuntime({ state: 'idle', phase: 'idle' }))}
      teamId="team-1"
      statusLabel={null}
      sendingFeedback={false}
      now={NOW}
    />,
  )

  assert.equal(host.innerHTML, '')
})

test('renders non-clickable subtask rows when onOpenNuphosLink is absent', async () => {
  mockSessions = [
    makeConversation({
      sessionId: 'sub-no-link',
      title: 'Read-only worker',
    }),
  ]
  mockRuntimeStates = new Map([
    ['sub-no-link', makeRuntime({ state: 'active', phase: 'executing' })],
  ])

  const host = await renderNode(
    <InlineBackgroundWork
      tab={makeTab(makeRuntime({ state: 'active', phase: 'executing' }))}
      teamId="team-1"
      statusLabel="Working…"
      sendingFeedback={false}
      now={NOW}
    />,
  )

  await act(async () => {
    ;(host.querySelector('button[aria-expanded]') as HTMLButtonElement).click()
  })

  const row = host.querySelector('[data-bg-item="subtask:sub-no-link"]')

  assert.ok(row)
  assert.equal(row.tagName, 'DIV')
})

test('a long Task wait shows one tip, gone when it ends, fails, asks or is turned off', async () => {
  const tips = () => activeHost!.querySelectorAll('[data-waiting-tip]').length
  const line = (tab: Tab, statusLabel: string | null = 'Working…') => (
    <InlineBackgroundWork
      tab={tab}
      teamId="team-1"
      statusLabel={statusLabel}
      sendingFeedback={false}
      now={NOW}
    />
  )
  const running = makeTab(makeRuntime({ state: 'active', phase: 'executing' }))
  const show = (node: React.ReactElement) => act(async () => activeRoot?.render(node))
  const wait = () => act(async () => void jest.advanceTimersByTime(TIP_DELAY_MS))

  jest.useFakeTimers()
  try {
    await renderNode(line(running))
    assert.equal(tips(), 0)
    await wait()
    assert.equal(tips(), 1)

    await show(line(makeTab(makeRuntime({ state: 'idle', phase: 'idle' })), null))
    assert.equal(tips(), 0)

    const request = { waitId: 'w', kind: 'agent-permission', ref: 'c', createdAt: 1 }

    for (const held of [
      { ...running, error: 'boom' },
      makeTab(makeRuntime({ state: 'active', phase: 'executing', requests: [request] })),
    ]) {
      await show(line(running))
      await wait()
      assert.equal(tips(), 1)
      await show(line(held as Tab))
      assert.equal(tips(), 0)
    }

    await show(line(running))
    await wait()
    await act(async () => setActivityDetailLevel('zen'))
    assert.equal(tips(), 0)
    await act(async () => setActivityDetailLevel('everything'))
    assert.equal(tips(), 1)
    await act(async () => setWaitingTipsEnabled(false))
    assert.equal(tips(), 0)
  } finally {
    setActivityDetailLevel('everything')
    setWaitingTipsEnabled(true)
    jest.useRealTimers()
  }
})
