import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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

dom.localStorage.setItem('nuphos.locale', 'pt-BR')
// happy-dom lays nothing out: every element measures 200 by 100.
Object.defineProperties(dom.HTMLElement.prototype, {
  clientWidth: { configurable: true, get: () => 200 },
  clientHeight: { configurable: true, get: () => 100 },
})

const { BarChartPanel } = await import('./BarChartPanel')
const { GaugePanel } = await import('./GaugePanel')
const { HeatmapPanel } = await import('./HeatmapPanel')
const { PieChartPanel } = await import('./PieChartPanel')
const { createRoot } = await import('react-dom/client')

const frames = [
  {
    fields: [
      { name: 'Time', type: 'time', values: [1000, 2000] },
      { name: 'Value', type: 'number', labels: { le: '1' }, values: [3, 4] },
    ],
  },
]

for (const [name, Panel] of Object.entries({
  BarChartPanel,
  GaugePanel,
  HeatmapPanel,
  PieChartPanel,
}))
  test(`${name} draws once its data arrives after "No data"`, async () => {
    const container = dom.document.createElement('div')
    const root = createRoot(container as unknown as HTMLElement)
    const show = (data: unknown) =>
      act(() =>
        root.render(
          createElement(Panel, { frames: data, panel: { options: {}, targets: [] } } as never),
        ),
      )

    await show([])
    assert.equal(container.textContent, 'Sem dados')
    await show(frames)
    assert.ok(container.querySelector('svg'))
    await act(() => root.unmount())
  })
