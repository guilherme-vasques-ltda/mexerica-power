import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query'
import { beforeEach, describe, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import {
  formatToolUsageMetric,
  isInsufficientToolCreditsError,
  toolCreditsQueryKey,
} from './tool-credits-types'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  Event: dom.Event,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const getCredits = mock(() =>
  Promise.resolve({ enabled: false, hasRecallByok: false, usageByTool: [] }),
)
const createCheckout = mock(() => Promise.resolve({ url: 'https://checkout.example.test/pack' }))
const openExternal = mock(() => Promise.resolve())

mock.module('../../api', () => ({
  api: {
    atlasGetTeamToolCredits: getCredits,
    atlasCreateTeamToolCreditsCheckout: createCheckout,
    appOpenExternal: openExternal,
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: { success: mock(), apiError: mock() },
}))

const { createRoot } = await import('react-dom/client')
const { ToolCreditsCard } = await import('./ToolCreditsCard')

beforeEach(() => {
  for (const fn of [getCredits, createCheckout, openExternal]) fn.mockClear()
})

describe('ToolCreditsCard (MEP-834)', () => {
  test('detects 402 insufficient_tool_credits errors and formats usage quantities', () => {
    assert.equal(isInsufficientToolCreditsError({ status: 402 }), true)
    assert.equal(isInsufficientToolCreditsError({ code: 'insufficient_tool_credits' }), true)
    assert.equal(isInsufficientToolCreditsError({ status: 500 }), false)
    assert.equal(
      formatToolUsageMetric({ service: 'meetings', requests: 2, seconds: 900, characters: 0 }),
      '15 min',
    )
    assert.equal(
      formatToolUsageMetric({ service: 'mexerica-ai', requests: 4, seconds: 0, characters: 0 }),
      '4',
    )
  })

  test('renders nothing on self-host when MEXERICA_BILLING_URL is unset (enabled: false)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
    const container = document.createElement('div')
    const root = createRoot(container)

    notifyManager.setScheduler(queueMicrotask)
    client.setQueryData(toolCreditsQueryKey('team-selfhost'), {
      enabled: false,
      hasRecallByok: false,
      usageByTool: [],
    })

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <ToolCreditsCard teamId="team-selfhost" isAdmin />
          </QueryClientProvider>,
        )
      })
      assert.equal(container.innerHTML, '')
    } finally {
      await act(async () => root.unmount())
      client.clear()
    }
  })

  test('renders balance, waiting-room notice, tool breakdown, Buy credits checkout, and BYOK action', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
    const container = document.createElement('div')
    const root = createRoot(container)
    const onOpenByok = mock()

    notifyManager.setScheduler(queueMicrotask)
    client.setQueryData(toolCreditsQueryKey('team-1'), {
      enabled: true,
      billingUrl: 'https://billing.example.test',
      hasRecallByok: false,
      balanceCredits: 500,
      balanceLabel: '500 in English from the server',
      currency: 'USD',
      balanceUnavailable: false,
      usageByTool: [{ service: 'meetings', requests: 2, seconds: 1_200, characters: 0 }],
    })

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <ToolCreditsCard teamId="team-1" isAdmin onOpenByok={onOpenByok} />
          </QueryClientProvider>,
        )
      })

      assert.ok(container.textContent?.includes('Tool credits'))
      assert.ok(container.textContent?.includes('500 credits'))
      assert.ok(container.textContent?.includes('waiting-room'))
      assert.ok(container.textContent?.includes('20 min'))

      const buttons = [...container.querySelectorAll('button')]
      const buyBtn = buttons.find((b) => b.textContent?.includes('Buy credits'))
      const byokBtn = buttons.find((b) => b.textContent?.includes('Use my own key (BYOK)'))

      assert.ok(buyBtn && byokBtn)
      await act(async () => {
        buyBtn.click()
      })
      assert.equal(createCheckout.mock.calls.length, 1)
      assert.equal(openExternal.mock.calls.length, 1)

      await act(async () => {
        byokBtn.click()
      })
      assert.equal(onOpenByok.mock.calls.length, 1)
    } finally {
      await act(async () => root.unmount())
      client.clear()
    }
  })
})
