import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BoxAccount, BoxAccountsState } from '../../../shared/mexerica/box-accounts'

let role: 'ADMINISTRATOR' | undefined
const calls: { name: string; args: unknown[] }[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (...args: unknown[]) => calls.push({ name: 'error', args }),
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: (...args: unknown[]) => calls.push({ name: 'success', args }),
  },
}))
mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => role }))

const limits = { maxRunning: 2, sizes: ['small'], autoStopHours: 8, createsPerDay: 5 }
const account: BoxAccount = {
  id: 'acc1',
  provider: 'agent',
  label: 'Equipe',
  limits,
  createdAt: '2026-12-20T00:00:00.000Z',
  keyRejected: false,
}
const providers = [{ id: 'agent', costNotice: 'auto_recharge' as const, usdCap: false }]

const windowApi = {
  mexericaBoxAccountBind: async (...args: unknown[]) => {
    calls.push({ name: 'bind', args })

    return account
  },
  mexericaBoxAccountChange: async (...args: unknown[]) => {
    calls.push({ name: 'change', args })

    return account
  },
  mexericaBoxAccountRemove: async (...args: unknown[]) => {
    calls.push({ name: 'remove', args })
  },
  mexericaBoxAccountsList: async () => null,
}

const { BoxAccountsPage } = await import('./BoxAccountsPage')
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

async function render(state: BoxAccountsState, admin: boolean) {
  queryClient.clear()
  calls.length = 0
  role = admin ? 'ADMINISTRATOR' : undefined
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(BoxAccountsPage, { teamId: 'team', state })))
  await act(wait)
  const type = async (selector: string, value: string) => {
    const input = dom.document.querySelector(selector) as unknown as HTMLInputElement

    assert.ok(input, selector)
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

      setter?.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await wait()
    })
  }
  const button = (label: string) =>
    [...dom.document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
  const click = async (element: unknown) => {
    assert.ok(element)
    await act(async () => {
      ;(element as HTMLElement).click()
      await wait()
    })
  }

  return {
    dom,
    text: () => dom.document.body.textContent ?? '',
    type,
    button,
    click,
    unmount: () => act(() => root.unmount()),
  }
}

test('an administrator connects an account with its limits; the key is sent once', async () => {
  const view = await render({ providers, accounts: [] }, true)

  assert.ok(view.text().includes('Connect an account'))
  assert.ok(view.text().includes('recharges the balance on its own'))
  assert.equal(view.button('Connect')?.hasAttribute('disabled'), true)
  await view.type('input[aria-label="Name"]', 'Equipe')
  await view.type('input[type="password"]', 'ak_exemplo_000000')
  await view.click(view.button('Connect'))
  assert.deepEqual(
    calls.filter((c) => c.name === 'bind').map((c) => c.args),
    [
      [
        'team',
        {
          provider: 'agent',
          label: 'Equipe',
          apiKey: 'ak_exemplo_000000',
          limits: { maxRunning: 2, autoStopHours: 8, createsPerDay: 5, sizes: [] },
        },
      ],
    ],
  )
  await view.unmount()
})

test('a change without a new key keeps the current one', async () => {
  const view = await render({ providers, accounts: [account] }, true)

  assert.ok(view.text().includes('Up to 2 at once · 5 new per day · turns off after 8 h'))
  await view.click(view.button('Change'))
  await view.click(view.button('Save'))
  assert.deepEqual(
    calls.filter((c) => c.name === 'change').map((c) => c.args),
    [['team', 'acc1', { label: 'Equipe', limits: { ...limits } }]],
  )
  await view.unmount()
})

test('a member sees the accounts and limits but no way to change them', async () => {
  const view = await render({ providers, accounts: [account] }, false)

  assert.ok(view.text().includes('Equipe'))
  assert.ok(view.text().includes('Sizes: small'))
  assert.ok(view.text().includes('Only an administrator can connect, change or remove an account.'))
  assert.equal(view.button('Change'), undefined)
  assert.equal(view.button('Disconnect'), undefined)
  assert.equal(view.dom.document.querySelector('input[type="password"]'), null)
  await view.unmount()
})

test('a key the provider stopped taking asks for a new one', async () => {
  const view = await render({ providers, accounts: [{ ...account, keyRejected: true }] }, true)

  assert.ok(view.text().includes('The provider stopped taking this key.'))
  await view.unmount()
})

test('a change refused for want of a fresh code asks for one and runs again', async () => {
  const { onStepUp } = await import('../../lib/stepUp')
  const { boxAccountWrites } = await import('./use-box-accounts')
  const reauth = new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({ message: 'Enter a code', code: 'reauth_required', details: { method: 'mfa' } })}`,
  )
  let asked = 0
  let tries = 0

  setUpDom()
  windowApi.mexericaBoxAccountRemove = async (...args: unknown[]) => {
    tries += 1
    if (tries === 1) throw reauth
    calls.push({ name: 'remove', args })
  }
  onStepUp(async () => {
    asked += 1

    return true
  })
  await boxAccountWrites.remove('team1', 'acc1')
  onStepUp(null)
  assert.equal(asked, 1)
  assert.equal(tries, 2)
})

test('a provider with multiple credentials shows only the JSON field names and accepts long tokens', async () => {
  const view = await render(
    { providers: [{ id: 'vercel', usdCap: false, costNotice: null }], accounts: [] },
    true,
  )
  const key = view.dom.document.querySelector('input[type="password"]')

  assert.equal(key?.getAttribute('placeholder'), '{"token":"…","projectId":"…","teamId":"…"}')
  await view.type('input[aria-label="Name"]', 'Equipe')
  await view.type(
    'input[type="password"]',
    JSON.stringify({ token: 'x'.repeat(1000), projectId: 'test', teamId: 'team' }),
  )
  assert.equal(view.button('Connect')?.hasAttribute('disabled'), false)
  await view.type('input[type="password"]', 'x'.repeat(4097))
  assert.equal(view.button('Connect')?.hasAttribute('disabled'), true)
  await view.unmount()
})

test('automatic suggestions are off until an administrator opts in, with an optional estimate', async () => {
  const view = await render({ providers, accounts: [] }, true)
  const toggle = view.dom.document.querySelector('button[role="switch"]')

  assert.equal(toggle?.getAttribute('aria-checked'), 'false')
  await view.click(toggle)
  await view.type('input[step="any"]', '0.16')
  await view.type('input[aria-label="Name"]', 'Team')
  await view.type('input[type="password"]', 'example-placeholder')
  await view.click(view.button('Connect'))
  const draft = calls.find((c) => c.name === 'bind')?.args[1] as { limits: { routing: unknown } }

  assert.deepEqual(draft.limits.routing, { automatic: true, hourlyUsd: 0.16 })
  await view.unmount()
})
