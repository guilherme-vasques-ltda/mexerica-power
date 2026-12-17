import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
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

let outcome: 'opened' | 'needs-computer' | 'failed' = 'opened'
const realShell = await import('./shell')

mock.module('./shell', () => ({
  ...realShell,
  useOpenBergaChat: (_team: string, _user: string, onSession: (id: string) => void) => ({
    pending: false,
    open: () => {
      if (outcome === 'opened') onSession('berga-1')

      return Promise.resolve(outcome)
    },
  }),
}))
mock.module('./LazyTower', () => ({
  LazyTower: () => createElement('div', { 'data-tower-page': '' }, 'TOWER'),
}))

const { renderBergaTower } = await import('./TowerPage')
const { resetTowerPanelForTest } = await import('./tower-panel')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  resetTowerPanelForTest()
})

async function open() {
  const opened: string[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      renderBergaTower({
        scope: { teamId: 'team' },
        currentUserId: 'u1',
        onOpenConversation: (id) => opened.push(id),
        onSelectActive: () => {},
        renderPage: (_key, _title, _icon, content) => content,
      }) as never,
    )
    await new Promise((resolve) => setTimeout(resolve, 10))
  })

  return { opened, page: () => dom.document.querySelector('[data-tower-page]'), root }
}

test('the tower’s old address opens BERGA’s chat with the tower beside it', async () => {
  outcome = 'opened'
  const view = await open()

  assert.deepEqual(view.opened, ['berga-1'])
  assert.equal(view.page(), null, 'no page of its own')
  assert.equal(JSON.parse(dom.localStorage.getItem('mexerica.berga.towerPanel') ?? '{}').open, true)
  await act(() => view.root.unmount())
})

for (const failed of ['needs-computer', 'failed'] as const)
  test(`where BERGA’s chat cannot open (${failed}), the tower shows as a page as before`, async () => {
    outcome = failed
    const view = await open()

    assert.deepEqual(view.opened, [])
    assert.ok(view.page())
    await act(() => view.root.unmount())
  })
