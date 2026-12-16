import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query'
import { beforeEach, describe, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { formatRecallKeyMask, RECALL_REGIONS, recallAccountQueryKey } from './recall-byok-types'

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

const getAccount = mock(() => Promise.resolve({ configured: false }))
const setAccount = mock(() =>
  Promise.resolve({
    configured: true,
    bindingId: 'bind-1',
    region: 'eu-central-1',
    last4: '9876',
    sttProvider: 'deepgram',
    hasCustomTranscriptProvider: false,
    updatedAt: '2026-12-16T00:00:00.000Z',
  }),
)
const testAccount = mock(() => Promise.resolve({ ok: true as const }))
const deleteAccount = mock(() => Promise.resolve())

mock.module('../../api', () => ({
  api: {
    atlasGetTeamRecallAccount: getAccount,
    atlasSetTeamRecallAccount: setAccount,
    atlasTestTeamRecallAccount: testAccount,
    atlasDeleteTeamRecallAccount: deleteAccount,
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: { success: mock(), apiError: mock() },
}))

const { createRoot } = await import('react-dom/client')
const { RecallByokCard } = await import('./RecallByokCard')

beforeEach(() => {
  for (const fn of [getAccount, setAccount, testAccount, deleteAccount]) fn.mockClear()
})

describe('RecallByokCard (MEP-831)', () => {
  test('formats saved key mask safely', () => {
    assert.equal(formatRecallKeyMask('9876'), '••••9876')
    assert.equal(formatRecallKeyMask(null), '••••')
  })

  test('renders 4 official regions, shows rejected-key alert, tests, and removes for admins', async () => {
    const team = { id: 'team-1', name: 'Workspace', role: 'ADMINISTRATOR' as const }
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
    const container = document.createElement('div')
    const root = createRoot(container)

    notifyManager.setScheduler(queueMicrotask)
    const configuredAccount = {
      configured: true as const,
      bindingId: 'bind-1',
      region: 'eu-central-1' as const,
      last4: '4321',
      sttProvider: 'deepgram' as const,
      hasCustomTranscriptProvider: false,
      keyRejectedAt: '2026-12-15T12:00:00.000Z',
      keyRejectedReason: 'Recall.ai rejected the workspace API key',
      updatedAt: '2026-12-15T12:00:00.000Z',
    }

    getAccount.mockResolvedValue(configuredAccount)
    client.setQueryData(recallAccountQueryKey(team.id), configuredAccount)

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <RecallByokCard team={team} />
          </QueryClientProvider>,
        )
      })

      assert.deepEqual(
        [...RECALL_REGIONS],
        ['us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'],
      )
      assert.ok(container.textContent?.includes('EU Central (eu-central-1)'))
      assert.ok(container.textContent?.includes('••••4321'))
      assert.ok(container.querySelector('[role="alert"]')?.textContent?.includes('rejected'))

      const buttons = [...container.querySelectorAll('button')]
      const testBtn = buttons.find((b) => b.textContent?.includes('Test connection'))
      const removeBtn = buttons.find((b) => b.textContent?.includes('Remove'))

      assert.ok(testBtn && removeBtn)
      await act(async () => {
        testBtn.click()
      })
      assert.equal(testAccount.mock.calls.length, 1)

      await act(async () => {
        removeBtn.click()
      })
      assert.equal(deleteAccount.mock.calls.length, 1)
    } finally {
      await act(async () => root.unmount())
      client.clear()
    }
  })

  test('renders read-only notice for non-admin members', async () => {
    const team = { id: 'team-2', name: 'Workspace', role: 'MEMBER' as const }
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
    const container = document.createElement('div')
    const root = createRoot(container)

    notifyManager.setScheduler(queueMicrotask)
    client.setQueryData(recallAccountQueryKey(team.id), {
      configured: true,
      bindingId: 'bind-2',
      region: 'us-west-2',
      last4: null,
      hasCustomTranscriptProvider: false,
      updatedAt: '2026-12-15T12:00:00.000Z',
    })

    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <RecallByokCard team={team} />
          </QueryClientProvider>,
        )
      })

      assert.equal(container.querySelector('form'), null)
      assert.ok(container.textContent?.includes('Only workspace administrators'))
    } finally {
      await act(async () => root.unmount())
      client.clear()
    }
  })
})
