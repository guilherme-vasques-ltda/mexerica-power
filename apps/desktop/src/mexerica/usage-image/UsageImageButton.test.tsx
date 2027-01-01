import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { usageImageWindow } from './summary.ts'

import type { TeamUsageAnswer, TeamUsageQuery } from '../../types/usage'
import type { UsageImage } from './summary'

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

const save = mock(async (_blob: Blob, _name: string) => undefined)
const drawn: UsageImage[] = []
const png = new Blob(['test'], { type: 'image/png' })

mock.module('../motion/media/index', () => ({ saveMotion: save }))
mock.module('./paint', () => ({
  HEIGHT: 500,
  WIDTH: 1200,
  usageImageLabels: () => ({ title: 'Team activity', range: '30 days', days: 'Days', count: '0' }),
  paintUsageImage: (canvas: HTMLCanvasElement, model: UsageImage) => {
    canvas.toBlob = (onBlob) => onBlob(png)
    drawn.push(model)

    return true
  },
}))

const { t } = await import('../../i18n')
const { createRoot } = await import('react-dom/client')
const { UsageImageButton } = await import('./UsageImageButton')

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

function control(name: string) {
  return [...document.querySelectorAll('button')].find((element) => element.textContent === name)
}

async function press(name: string) {
  const button = control(name)

  if (!button) throw new Error(`Button not found: ${name}`)
  await act(async () => button.click())
}

async function shown(text: string) {
  for (let attempt = 0; attempt < 20 && !document.body.textContent?.includes(text); attempt++) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 25)))
  }
  expect(document.body.textContent).toContain(text)
}

test('queries the active team without filters, discards a late old answer and exports only on click', async () => {
  const queries: [string, TeamUsageQuery][] = []
  const resolve = new Map<string, (data: TeamUsageAnswer) => void>()

  Object.defineProperty(dom, 'api', {
    configurable: true,
    value: {
      atlasQueryTeamUsage: (team: string, query: TeamUsageQuery) => {
        queries.push([team, query])

        return new Promise<TeamUsageAnswer>((done) => resolve.set(team, done))
      },
    },
  })
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const render = (team: string) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <UsageImageButton key={team} teamId={team} />
        </QueryClientProvider>,
      ),
    )

  try {
    await render('team-a')
    expect(queries).toEqual([])
    await press('Prepare usage image')
    await shown(t('Loading token usage'))

    await render('team-b')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    await press('Prepare usage image')
    await shown(t('Loading token usage'))

    const period = usageImageWindow(new Date())
    const empty = { rows: [], names: {} }

    expect(queries).toEqual([
      ['team-a', period.query],
      ['team-b', period.query],
    ])
    await act(async () => resolve.get('team-a')?.(empty))
    await shown(t('Loading token usage'))
    expect(control('Download PNG')).toBeUndefined()
    expect(drawn).toEqual([])

    await act(async () =>
      resolve.get('team-b')?.({
        rows: [
          {
            keys: { time: period.days[0], member: 'hidden-id' },
            totalTokens: 0,
            inputTokens: 0,
            cachedInputTokens: 0,
            cacheWriteTokens: 0,
            outputTokens: 0,
            reasoningTokens: 0,
            costUsd: 912.34,
          },
        ],
        names: { member: { 'hidden-id': 'Hidden name' } },
      }),
    )
    await shown('Download PNG')
    expect(drawn.at(-1)).toEqual({
      from: period.days[0],
      through: period.days.at(-1),
      activeDays: 0,
      distribution: Array<number>(30).fill(0),
    })
    expect(save).not.toHaveBeenCalled()
    await press('Download PNG')
    expect(save).toHaveBeenCalledWith(png, 'mexerica-usage')
  } finally {
    await act(async () => root.unmount())
    client.clear()
  }
}, 90_000)
