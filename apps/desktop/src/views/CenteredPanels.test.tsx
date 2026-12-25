import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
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

const reported: { phase?: string; message: string }[] = []
const analytics = await import('../lib/analytics')

mock.module('../lib/analytics', () => ({
  ...analytics,
  trackError: (error: { phase?: string; message: string }) => reported.push(error),
}))
mock.module('../lib/query/grafana', () => ({
  useGrafanaDashboards: () => ({ data: undefined, error: new Error('Grafana is down') }),
}))

const { GrafanaDashboardListView } = await import('./GrafanaDashboardListView')
const { LoadingPanel } = await import('./gitlab/panels')
const { createRoot } = await import('react-dom/client')

async function render(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(element))
  const text = container.textContent

  await act(() => root.unmount())

  return text
}

test('a list that shows an error reports it', async () => {
  const text = await render(
    createElement(GrafanaDashboardListView, {
      target: { teamId: 'team', instanceId: 'grafana' } as never,
      onSelect: () => undefined,
    }),
  )

  assert.equal(text, 'Grafana is down')
  assert.deepEqual(
    reported.map(({ phase, message }) => [phase, message]),
    [['grafana_dashboard_list_error', 'Grafana is down']],
  )
})

test('the GitLab loading panel speaks the language of the app', async () => {
  assert.equal(await render(createElement(LoadingPanel)), 'Carregando…')
})
