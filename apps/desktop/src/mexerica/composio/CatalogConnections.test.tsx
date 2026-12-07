import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { CatalogCapabilities, CatalogConnection } from './contract'

const calls: { name: string; args: unknown[] }[] = []
let shareFails = false

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (...args: unknown[]) => calls.push({ name: 'toast', args }),
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: () => {},
  },
}))

const windowApi = {
  atlasConnectionNames: () => Promise.resolve(null),
  atlasRequestShare: async (...args: unknown[]) => {
    calls.push({ name: 'share', args })
    if (shareFails) {
      throw new Error(
        `__ATLAS_API_ERROR__${JSON.stringify({ code: 'connection_not_found', message: 'gone' })}`,
      )
    }
  },
}

const { CatalogConnectionList } = await import('./CatalogConnections')
const { queryClient } = await import('../../lib/query/client')
const { useRequestShare } = await import('./use-team-connections')

const caps: CatalogCapabilities = {
  catalog: true,
  connections: true,
  teamConnections: true,
  shareRequests: true,
}
const row = (extra: Partial<CatalogConnection>): CatalogConnection => ({
  id: '64b5f1c2e4b0a1d2c3e4f5c1',
  toolkit: 'gmail',
  serviceName: 'Gmail',
  status: 'active',
  displayName: 'Gmail 1',
  name: null,
  number: 1,
  ...extra,
})

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

async function render(rows: CatalogConnection[], teamId = 'team') {
  queryClient.clear()
  calls.length = 0
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(createElement(CatalogConnectionList, { teamId, capabilities: caps, rows })),
  )
  await settle()
  const buttons = (label: string) =>
    [...dom.document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === label)
  const click = async (label: string) => {
    const [button] = buttons(label)

    assert.ok(button, label)
    await act(async () => {
      ;(button as unknown as HTMLElement).click()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
  }

  return {
    text: () => dom.document.body.textContent ?? '',
    buttons,
    click,
    unmount: () => act(() => root.unmount()),
  }
}

test('a row the server keeps private has no share button and says why', async () => {
  const view = await render([row({ shareable: false, identity: 'ana@example.test' })])

  assert.equal(view.buttons('Share with the team').length, 0)
  assert.ok(
    view
      .text()
      .includes('Account brought over from the direct Google connection: it stays only with you.'),
  )
  await view.unmount()
})

test('a shareable row, or one from an older server that says nothing, offers sharing', async () => {
  const view = await render([
    row({ shareable: true }),
    row({ id: '64b5f1c2e4b0a1d2c3e4f5c2', displayName: 'Gmail 2', number: 2 }),
  ])

  assert.equal(view.buttons('Share with the team').length, 2)
  assert.ok(!view.text().includes('direct Google connection'))
  await view.unmount()
})

test('without a team selected there is no share button', async () => {
  const view = await render([row({ shareable: true })], '')

  assert.equal(view.buttons('Share with the team').length, 0)
  await view.unmount()
})

test('each row shows its account, so two accounts of one service read apart', async () => {
  const view = await render([
    row({ identity: 'ana@example.test' }),
    row({
      id: '64b5f1c2e4b0a1d2c3e4f5c2',
      displayName: 'Gmail 2',
      number: 2,
      identity: 'bia@example.test',
    }),
  ])

  assert.ok(view.text().includes('Gmail · ana@example.test · Only me'))
  assert.ok(view.text().includes('Gmail · bia@example.test · Only me'))
  await view.unmount()
})

test('a share the server refuses as unknown says it could not be shared, not that it is gone', async () => {
  shareFails = true
  try {
    queryClient.clear()
    calls.length = 0
    const dom = setUpDom()
    const { createRoot } = await import('react-dom/client')
    const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
    let share: ReturnType<typeof useRequestShare> | undefined
    const Probe = () => {
      share = useRequestShare('team')

      return null
    }

    await act(() => root.render(createElement(Probe)))
    await act(async () => {
      share?.mutate('64b5f1c2e4b0a1d2c3e4f5c1')
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    assert.deepEqual(calls.find(({ name }) => name === 'toast')?.args, [
      'Could not ask to share it',
      'Could not share this connection.',
    ])
    await act(() => root.unmount())
  } finally {
    shareFails = false
  }
})
