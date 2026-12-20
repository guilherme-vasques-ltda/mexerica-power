import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { OttoAccount, OttoState } from '../../../shared/mexerica/otto'

const calls: { name: string; args: unknown[] }[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (...args: unknown[]) => calls.push({ name: 'error', args }),
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: (...args: unknown[]) => calls.push({ name: 'success', args }),
  },
}))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({
    data: [
      { sessionId: 'bot-1', title: 'Redatora', isOwner: true, kind: 'bot', avatar: '05-rembrandt' },
    ],
  }),
}))

const account: OttoAccount = {
  id: 'acc1',
  name: 'Otto',
  status: 'active',
  accountName: 'Ana Souza',
  accountEmail: 'ana@exemplo.com.br',
  networks: [
    { network: 'x', status: 'active', name: 'Ana', handle: 'ana_exemplo' },
    { network: 'linkedin', status: 'expired', name: 'Ana', handle: 'anasouza' },
  ],
  pages: [{ id: '123', name: 'Loja Exemplo' }],
  canPublish: true,
  botIds: [],
  createdAt: '2026-12-01T00:00:00.000Z',
}

const windowApi = {
  mexericaOttoConnect: async (...args: unknown[]) => {
    calls.push({ name: 'connect', args })

    return account
  },
  mexericaOttoSetBot: async (...args: unknown[]) => {
    calls.push({ name: 'bot', args })

    return { ...account, botIds: ['bot-1'] }
  },
  mexericaOttoDisconnect: async (...args: unknown[]) => {
    calls.push({ name: 'disconnect', args })
  },
  mexericaOttoRename: async () => account,
  mexericaOttoRefresh: async () => account,
  mexericaOttoList: async () => null,
}

const { OttoPage } = await import('./OttoPage')
const { queryClient } = await import('../../lib/query/client')

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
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

async function render(state: OttoState) {
  queryClient.clear()
  calls.length = 0
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(OttoPage, { teamId: 'team', state })))
  await act(wait)
  const click = async (element: unknown) => {
    assert.ok(element)
    await act(async () => {
      ;(element as HTMLElement).click()
      await wait()
    })
  }
  const button = (label: string) =>
    [...dom.document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)

  return {
    dom,
    text: () => dom.document.body.textContent ?? '',
    button,
    click,
    unmount: () => act(() => root.unmount()),
  }
}

test('with no account, the page shows the steps and sends the pasted key once', async () => {
  const view = await render({ available: true, maxAccounts: 10, accounts: [] })

  assert.ok(view.text().includes('Connect your Otto account'))
  assert.ok(view.text().includes('Go to Settings → MCP and create a new key.'))
  assert.ok(view.text().includes('How to get the key'))
  const input = view.dom.document.querySelector(
    'input[type="password"]',
  ) as unknown as HTMLInputElement

  assert.ok(input)
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

    setter?.call(input, 'otk_exemplo_0000000000000')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await wait()
  })
  await view.click(view.button('Connect'))
  assert.deepEqual(
    calls.filter((c) => c.name === 'connect').map((c) => c.args),
    [['team', 'otk_exemplo_0000000000000']],
  )
  await view.unmount()
})

test('an account shows its networks, its page and a switch per Bot', async () => {
  const view = await render({ available: true, maxAccounts: 10, accounts: [account] })

  for (const piece of [
    'Ana Souza',
    'X @ana_exemplo',
    'Reconnect in Otto',
    'Loja Exemplo',
    'Redatora',
    'Cannot use',
  ])
    assert.ok(view.text().includes(piece), piece)
  const toggle = view.dom.document.querySelector('[aria-label="Allow Redatora to use Otto"]')

  await view.click(toggle)
  assert.deepEqual(
    calls.filter((c) => c.name === 'bot').map((c) => c.args),
    [['team', 'acc1', 'bot-1', true]],
  )
  await view.unmount()
})

test('a server with Otto turned off says so and offers no key field', async () => {
  const view = await render({ available: false, maxAccounts: 10, accounts: [] })

  assert.ok(view.text().includes('Turned off on this server'))
  assert.equal(view.dom.document.querySelector('input[type="password"]'), null)
  await view.unmount()
})
