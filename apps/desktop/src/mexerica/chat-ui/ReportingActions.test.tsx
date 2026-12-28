import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement as h } from 'react'

import { IndicatorQuote } from '../chat-quote/indicatorQuote'
import { quotableMessageAttrs } from '../chat-quote/contract'

import { dateGroup } from './chartDates'

import type { QuoteSelectionTarget } from '../chat-quote/contract'
import type { ChartPayload } from '../../components/agent/chartPayload'

const dom = new Window()

for (const [name, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { configurable: true, value })
const { createRoot } = await import('react-dom/client')
const { InfoCard } = await import('./InfoCard')
const { PreviewVideo } = await import('./PreviewVideo')

test('the quoted number belongs to the precise message and uses the displayed value', async () => {
  const quotes: QuoteSelectionTarget[] = []
  const host = document.createElement('div')
  const root = createRoot(host)
  const card = h(InfoCard, {
    block: {
      v: 1,
      type: 'info-card',
      props: {
        title: 'Sales',
        asOf: '2026-12-12',
        stats: [
          { label: 'Units', value: 18400, unit: 'kg', delta: { direction: 'down', value: '8%' } },
        ],
      },
    },
  })

  await act(async () =>
    root.render(
      h(
        IndicatorQuote.Provider,
        { value: (q) => quotes.push(q) },
        ['a', 'b'].map((id) => h('div', { key: id, ...quotableMessageAttrs(id, 'Bot') }, card)),
      ),
    ),
  )
  const buttons = host.querySelectorAll('button')

  assert.equal(buttons.length, 2)
  buttons[1]!.click()
  assert.equal(quotes.length, 1)
  assert.equal(quotes[0]?.messageId, 'b')
  assert.equal(quotes[0]?.authorName, 'Bot')
  assert.ok(quotes[0]?.text.includes(buttons[1]!.textContent!.trim()))
  assert.match(quotes[0]!.text, /kg.*8%.*2026/u)
  await act(async () => root.render(card))
  assert.equal(host.querySelector('button'), null)
  await act(async () => root.unmount())
})

test('date synchronization belongs to the response and requires unique real calendar dates', () => {
  const chart = (...dates: string[]): ChartPayload => ({
    type: 'line',
    title: 'Sales',
    xKey: 'day',
    data: dates.map((day) => ({ day, n: 2 })),
    series: [{ key: 'n' }],
  })
  const a = chart('2026-12-10', '2026-12-11', '2026-12-12')

  assert.equal(dateGroup(a, 'a'), dateGroup(chart('2026-12-10', '2026-12-12'), 'a'))
  assert.notEqual(dateGroup(a, 'a'), dateGroup(a, 'b'))
  for (const c of [
    chart('2026-02-29'),
    chart('01', '02'),
    chart('2026-12-10', '2026-12-10'),
    { ...a, type: 'pie' as const },
  ])
    assert.equal(dateGroup(c, 'a'), undefined)
  assert.equal(dateGroup(a), undefined)
})

test('the video can recover without replacing the element or stopping sound', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)

  await act(async () => root.render(h(PreviewVideo, { src: 'blob:test' })))
  const video = host.querySelector('video')!

  assert.equal(host.querySelector('[role=status]'), null)
  Object.defineProperties(video, {
    readyState: { value: 2 },
    videoWidth: { configurable: true, value: 0 },
    videoHeight: { configurable: true, value: 0 },
  })
  await act(async () => {
    video.dispatchEvent(new dom.Event('loadeddata') as unknown as Event)
  })
  assert.ok(host.querySelector('[role=status]'))
  Object.defineProperties(video, { videoWidth: { value: 320 }, videoHeight: { value: 200 } })
  await act(async () => {
    video.dispatchEvent(new dom.Event('playing') as unknown as Event)
  })
  assert.equal(host.querySelector('[role=status]'), null)
  assert.equal(host.querySelector('video'), video)
  await act(async () => root.unmount())
})
