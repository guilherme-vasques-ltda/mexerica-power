import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { OfficialMcpProvider } from '../../../shared/mexerica/official-mcp'

const calls: { name: string; args: unknown[] }[] = []
let providers: OfficialMcpProvider[] | null = []
let revoked = true

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (...args: unknown[]) => calls.push({ name: 'error', args }),
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: (...args: unknown[]) => calls.push({ name: 'success', args }),
  },
}))

const windowApi = {
  mexericaOfficialMcpList: () => Promise.resolve(providers),
  mexericaStartOfficialMcp: async (...args: unknown[]) => {
    calls.push({ name: 'start', args })
  },
  mexericaDisconnectOfficialMcp: async (...args: unknown[]) => {
    calls.push({ name: 'disconnect', args })

    return { revoked }
  },
  onOfficialMcpDeepLink: () => () => undefined,
}

const { OfficialMcpDetail, OfficialMcpDialogs } = await import('./OfficialMcpCards')
const { officialMcpCards, useOfficialMcpCards } = await import('./use-official-mcp-cards')
const { queryClient } = await import('../../lib/query/client')

const connection = {
  status: 'active' as const,
  scopes: ['read'],
  botIds: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
}
const provider = (
  extra: Partial<OfficialMcpProvider> & Pick<OfficialMcpProvider, 'id' | 'name'>,
) => ({
  available: true,
  broadOnly: false,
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

const wait = () => new Promise((resolve) => setTimeout(resolve, 20))

function Grid() {
  const state = useOfficialMcpCards('team', () => true)

  if (state.detail) return createElement(OfficialMcpDetail, { state, provider: state.detail })

  return createElement(
    'div',
    null,
    ...['sales', 'social', 'finance', 'media'].flatMap((category) =>
      officialMcpCards(state, category).map(({ node }) => node),
    ),
    createElement(OfficialMcpDialogs, { state }),
  )
}

async function render(list: OfficialMcpProvider[] | null) {
  providers = list
  queryClient.clear()
  calls.length = 0
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(Grid)))
  await act(wait)
  const buttons = (label: string) =>
    [...dom.document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === label)
  const click = async (element: unknown) => {
    assert.ok(element)
    await act(async () => {
      ;(element as HTMLElement).click()
      await wait()
    })
  }

  const card = (label: string) => dom.document.querySelector(`button[aria-label="${label}"]`)

  return {
    dom,
    card,
    text: () => dom.document.body.textContent ?? '',
    buttons,
    click,
    unmount: () => act(() => root.unmount()),
  }
}

test('an older server lists nothing, so no card shows', async () => {
  const view = await render(null)

  assert.equal(view.text(), '')
  await view.unmount()
})

test('each provider shows as a card, with its state', async () => {
  const view = await render([
    provider({ id: 'titanos', name: 'Titanos' }),
    provider({ id: 'otto', name: 'Otto Doti', connection: { ...connection, provider: 'otto' } }),
    provider({
      id: 'visor',
      name: 'Visor Finance',
      connection: { ...connection, provider: 'visor', botIds: ['b1', 'b2'] },
    }),
    provider({ id: 'higgsfield', name: 'Higgsfield', available: false }),
  ])

  for (const name of ['Titanos', 'Otto Doti', 'Visor Finance', 'Higgsfield'])
    assert.ok(view.text().includes(name), name)
  assert.ok(view.text().includes('Connected · no Bot allowed'))
  assert.ok(view.text().includes('Connected · Bots allowed: 2'))
  assert.ok(view.text().includes('An administrator needs to turn it on'))
  assert.ok(!view.text().includes('Not available on this server yet'))
  await view.unmount()
})

test('a provider the server has not turned on opens a page that says who turns it on', async () => {
  const view = await render([provider({ id: 'titanos', name: 'Titanos', available: false })])

  await view.click(view.card('Add Titanos'))
  assert.equal(calls.filter(({ name }) => name === 'start').length, 0)
  assert.equal(view.dom.document.querySelector('[role="dialog"]'), null)
  assert.ok(view.text().includes('Not turned on yet'))
  assert.ok(
    view
      .text()
      .includes(
        'An administrator needs to turn on Titanos on this server. Then you sign in here with your own Titanos account.',
      ),
  )
  assert.equal(view.buttons('Connect').length, 0)
  await view.unmount()
})

test('a provider with a narrow permission opens the sign-in right away', async () => {
  const view = await render([provider({ id: 'titanos', name: 'Titanos' })])

  await view.click(view.card('Add Titanos'))
  assert.deepEqual(calls.find(({ name }) => name === 'start')?.args, ['team', 'titanos', undefined])
  await view.unmount()
})

test('a broad-only provider asks for the acceptance first, and only then signs in', async () => {
  const view = await render([provider({ id: 'helium10', name: 'Helium 10', broadOnly: true })])

  await view.click(view.card('Add Helium 10'))
  assert.equal(calls.filter(({ name }) => name === 'start').length, 0)
  assert.ok(view.text().includes('Broad permission'))
  const [continueButton] = view.buttons('Continue in the browser')

  assert.ok(continueButton?.hasAttribute('disabled'))
  await view.click(view.dom.document.querySelector('[role="checkbox"]')?.closest('label'))
  assert.ok(!view.buttons('Continue in the browser')[0]?.hasAttribute('disabled'))
  await view.click(view.buttons('Continue in the browser')[0])
  assert.deepEqual(calls.find(({ name }) => name === 'start')?.args, ['team', 'helium10', true])
  await view.unmount()
})

test('a disconnect the provider did not confirm tells the person to revoke it there too', async () => {
  revoked = false
  try {
    const view = await render([
      provider({ id: 'otto', name: 'Otto Doti', connection: { ...connection, provider: 'otto' } }),
    ])

    await view.click(view.card('Open Otto Doti'))
    await view.click(view.buttons('Disconnect')[0])
    assert.deepEqual(calls.find(({ name }) => name === 'disconnect')?.args, ['team', 'otto'])
    assert.deepEqual(calls.find(({ name }) => name === 'error')?.args, [
      'Otto Doti disconnected here',
      'Otto Doti did not confirm the access was revoked. Revoke it on the Otto Doti site too.',
    ])
    await view.unmount()
  } finally {
    revoked = true
  }
})
