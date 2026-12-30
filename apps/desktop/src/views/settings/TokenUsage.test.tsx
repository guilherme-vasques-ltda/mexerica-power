import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { TeamUsageAnswer } from '../../types/usage'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  localStorage: dom.localStorage,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
notifyManager.setScheduler(queueMicrotask)

mock.module('../../mexerica/usage-spike/UsageSpikeSetting', () => ({
  UsageSpikeSetting: () => null,
}))

const { createRoot } = await import('react-dom/client')
const { TokenUsage } = await import('./TokenUsage')

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const button = () =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'Prepare usage image')
const choice = () => document.querySelector('[role="switch"]')

const ROW = {
  keys: { model: 'model-x' },
  inputTokens: 9,
  cachedInputTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
  totalTokens: 9,
}

test('only a team the server names sees the usage image and its switch', async () => {
  const waiting = new Map<string, ((answer: TeamUsageAnswer) => void)[]>()

  Object.defineProperty(dom, 'api', {
    configurable: true,
    value: {
      atlasQueryTeamUsage: (team: string) =>
        new Promise<TeamUsageAnswer>((done) =>
          waiting.set(team, [...(waiting.get(team) ?? []), done]),
        ),
    },
  })
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const show = (team: string) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <TokenUsage teamId={team} instances={[]} />
        </QueryClientProvider>,
      ),
    )
  const answer = (team: string, more: { usageImage?: true } = {}) =>
    act(async () => {
      for (const done of waiting.get(team) ?? []) done({ rows: [ROW], names: {}, ...more })
      await new Promise((resolve) => setTimeout(resolve, 25))
    })

  try {
    await show('pilot')
    expect(button()).toBeUndefined()
    await answer('pilot', { usageImage: true })
    expect(button()).toBeDefined()
    expect(choice()).not.toBeNull()

    // Filtering the table reads again and leaves them where they are.
    const row = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('model-x'),
    )

    expect(row).toBeDefined()
    await act(async () => row?.click())
    expect(button()).toBeDefined()
    expect(choice()).not.toBeNull()

    // The pilot team's answer stays on screen while the next team loads.
    await show('other')
    expect(button()).toBeUndefined()
    expect(choice()).toBeNull()
    await answer('other')
    expect(button()).toBeUndefined()
    expect(choice()).toBeNull()
  } finally {
    await act(async () => root.unmount())
    client.clear()
  }
}, 90_000)
