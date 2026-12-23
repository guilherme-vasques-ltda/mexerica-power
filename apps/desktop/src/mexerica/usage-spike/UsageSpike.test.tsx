import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { UsageSpike, UsageSpikeNotice } from '../../../shared/mexerica/usage-spike'
import type { ReactNode } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  MouseEvent: dom.MouseEvent,
  localStorage: { getItem: () => 'en', setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const NOTICE: UsageSpikeNotice = {
  unit: 'cost',
  multiple: 3.7,
  average: 5,
  today: 18.5,
  day: '2026-12-22',
  shown: false,
  conversation: { sessionId: 'chat', title: 'Revisar catálogo' },
}

let server: UsageSpike | null
let saves: boolean[]
let failSave: boolean
let claims: string[]
let claim: () => Promise<boolean>
let system: { title: string; body: string; sessionId: string }[]
let focused: boolean

dom.document.hasFocus = () => focused
Object.assign(dom, {
  api: {
    apiUrlSync: () => 'https://server.invalid',
    mexericaReadUsageSpike: async () => server,
    mexericaSaveUsageSpike: async (_team: string, enabled: boolean) => {
      saves.push(enabled)
      if (failSave) throw new Error('offline')
      server = { enabled, notice: enabled ? (server?.notice ?? null) : null }

      return enabled
    },
    mexericaClaimUsageSpike: (_team: string, day: string) => {
      claims.push(day)

      return claim()
    },
    agentNotifyStopped: async (args: (typeof system)[number]) => void system.push(args),
  },
})

const { QueryClientProvider } = await import('@tanstack/react-query')
const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const { toastManager } = await import('../../components/ui/toast')
const { UsageSpikeHost } = await import('./UsageSpikeHost')
const { UsageSpikeSetting } = await import('./UsageSpikeSetting')

type Toast = {
  title: ReactNode
  description: ReactNode
  data?: { action?: { label: string; onClick(): void } }
}

let toasts: Toast[]

toastManager.add = ((toast: Toast) => {
  toasts.push(toast)

  return 'id'
}) as never

beforeEach(() => {
  server = { enabled: true, notice: NOTICE }
  saves = []
  failSave = false
  claims = []
  claim = () => Promise.resolve(true)
  system = []
  focused = true
  toasts = []
  queryClient.clear()
})

const settle = async () => {
  for (let index = 0; index < 6; index++) await act(() => Bun.sleep(5))
}

async function show(view: ReactNode, run: (node: HTMLElement) => Promise<void> | void) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)

  dom.document.body.append(node as never)
  try {
    await act(() =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <CurrentUserContext.Provider value={{ id: 'ana' } as never}>
            {view}
          </CurrentUserContext.Provider>
        </QueryClientProvider>,
      ),
    )
    await settle()
    await run(node)
  } finally {
    await act(() => root.unmount())
    node.remove()
  }
}

const opened: string[][] = []
const host = (
  <UsageSpikeHost teamId="team" onOpenConversation={(...args) => void opened.push(args)} />
)
const { renderToStaticMarkup } = await import('react-dom/server')
const words = (toast?: Toast) => renderToStaticMarkup(<>{toast?.description}</>)

test('tells once in the app, says it is an estimate and opens the conversation', async () => {
  await show(host, async () => {
    assert.equal(toasts.length, 1)
    assert.equal(toasts[0]?.title, 'Today you have already used 3.7 times your normal')
    assert.match(words(toasts[0]), /Revisar catálogo/u)
    assert.match(words(toasts[0]), /not a charge/u)
    assert.match(words(toasts[0]), /View usage/u)
    assert.doesNotMatch(words(toasts[0]), /\$/u)
    assert.equal(toasts[0]?.data?.action?.label, 'View conversation')
    toasts[0]?.data?.action?.onClick()
    assert.deepEqual(opened.at(-1), ['chat', 'team'])
    await act(() => queryClient.invalidateQueries())
    await settle()
    assert.equal(toasts.length, 1)
    assert.deepEqual(claims, ['2026-12-22'])
    assert.equal(system.length, 0)
  })
})

test('uses the system notification when the person is looking elsewhere', async () => {
  focused = false
  await show(host, () => {
    assert.equal(toasts.length, 0)
    assert.equal(system.length, 1)
    assert.equal(system[0]?.sessionId, 'chat')
    assert.match(system[0]?.body ?? '', /not a charge/u)
  })
})

test('without a conversation to name, offers the usage page and names none', async () => {
  server = { enabled: true, notice: { ...NOTICE, unit: 'tokens', conversation: null } }
  const sections: unknown[] = []

  dom.addEventListener('mexerica:open-settings', (event) =>
    sections.push((event as unknown as CustomEvent).detail),
  )
  await show(host, () => {
    assert.equal(toasts[0]?.data?.action?.label, 'View usage')
    assert.doesNotMatch(words(toasts[0]), /weighed most|charge|estimate/iu)
    assert.match(words(toasts[0]), /not by money/u)
    toasts[0]?.data?.action?.onClick()
    assert.deepEqual(sections, ['workspace.computers'])
  })
})

test('says nothing when another app told it, when shown, off, normal or on an old server', async () => {
  claim = () => Promise.resolve(false)
  await show(host, () => assert.deepEqual([claims.length, toasts.length], [1, 0]))
  for (const quiet of [
    { enabled: true, notice: { ...NOTICE, shown: true } },
    { enabled: false, notice: null },
    { enabled: true, notice: null },
    null,
  ]) {
    queryClient.clear()
    claims = []
    server = quiet
    await show(host, () => assert.deepEqual([claims.length, toasts.length], [0, 0]))
  }
})

test('a failed claim is tried again at the next reading', async () => {
  claim = () => Promise.reject(new Error('offline'))
  await show(host, async () => {
    assert.equal(toasts.length, 0)
    claim = () => Promise.resolve(true)
    await act(() => queryClient.invalidateQueries())
    await settle()
    assert.equal(toasts.length, 1)
  })
})

test('the switch has a name, saves, hides today’s notice and comes back on a failure', async () => {
  await show(<UsageSpikeSetting teamId="team" />, async (node) => {
    const toggle = () => node.querySelector<HTMLButtonElement>('[role="switch"]')!

    assert.equal(toggle().getAttribute('aria-label'), 'Tell me when my use is far above my normal')
    assert.equal(toggle().getAttribute('aria-checked'), 'true')
    assert.match(node.querySelector('[role="status"]')?.textContent ?? '', /\$18\.50.*\$5\.00/u)
    await act(() => toggle().click())
    await settle()
    assert.deepEqual(saves, [false])
    assert.equal(toggle().getAttribute('aria-checked'), 'false')
    assert.equal(node.querySelector('[role="status"]'), null)
    failSave = true
    await act(() => toggle().click())
    await settle()
    assert.deepEqual(saves, [false, true])
    assert.equal(toggle().getAttribute('aria-checked'), 'false')
  })
})

test('the switch is hidden on an old server', async () => {
  server = null
  await show(<UsageSpikeSetting teamId="team" />, (node) => assert.equal(node.textContent, ''))
})
