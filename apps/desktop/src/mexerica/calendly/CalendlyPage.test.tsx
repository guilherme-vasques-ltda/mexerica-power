import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { CalendlyAccount, CalendlyState } from '../../../shared/mexerica/calendly'

const calls: { name: string; args: unknown[] }[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (...args: unknown[]) => calls.push({ name: 'error', args }),
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: (...args: unknown[]) => calls.push({ name: 'success', args }),
  },
}))
mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: (props: {
    open: boolean
    title: string
    description: string
    confirmLabel: string
    onConfirm: () => void
  }) =>
    props.open
      ? createElement(
          'div',
          { role: 'alertdialog' },
          props.title,
          props.description,
          createElement('button', { type: 'button', onClick: props.onConfirm }, props.confirmLabel),
        )
      : null,
}))
mock.module('../composio/ConnectionLogo', () => ({ ConnectionLogo: () => null }))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({
    data: [
      { sessionId: 'b1', title: 'Agenda', isOwner: true, avatar: '05-rembrandt' },
      { sessionId: 'b2', title: 'Vendas', isOwner: true, avatar: '06-vermeer' },
    ],
  }),
}))

const account = (extra: Partial<CalendlyAccount> = {}): CalendlyAccount => ({
  id: 'a1',
  name: 'Calendly',
  calendlyName: 'Ana Exemplo',
  email: 'ana@example.com',
  tokenTail: 'x9Z1',
  status: 'active',
  missingScopes: [],
  orgAdmin: null,
  bots: [],
  notices: null,
  createdAt: '2026-12-19T00:00:00.000Z',
  ...extra,
})

const windowApi = {
  mexericaCalendlyConnect: async (...args: unknown[]) => {
    calls.push({ name: 'connect', args })

    return account()
  },
  mexericaCalendlySetBot: async (...args: unknown[]) => {
    calls.push({ name: 'setBot', args })

    return account()
  },
  mexericaCalendlyRename: async () => account(),
  mexericaCalendlySetNotices: async (...args: unknown[]) => {
    calls.push({ name: 'setNotices', args })

    return account()
  },
  mexericaCalendlyDisconnect: async (...args: unknown[]) => {
    calls.push({ name: 'disconnect', args })
  },
  mexericaCalendlyList: async () => null,
  appOpenExternal: async (...args: unknown[]) => {
    calls.push({ name: 'open', args })
  },
}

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
const SCOPES = ['users:read', 'scheduled_events:read', 'scheduling_links:write']

async function render(state: CalendlyState) {
  const { CalendlyPage } = await import('./CalendlyPage')
  const { queryClient } = await import('../../lib/query/client')

  queryClient.clear()
  calls.length = 0
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(CalendlyPage, { teamId: 'team', state })))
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

  return {
    dom,
    text: () => dom.document.body.textContent ?? '',
    buttons,
    click,
    unmount: () => act(() => root.unmount()),
  }
}

test('with no account, the page shows the three steps and sends the pasted key once', async () => {
  const view = await render({ available: true, scopes: SCOPES, accounts: [] })

  assert.ok(view.text().includes('Open Calendly and create a personal key'))
  assert.ok(view.text().includes('Tick these permissions'))
  assert.ok(view.text().includes('See your meetings'))
  assert.ok(view.text().includes('scheduling_links:write'))
  const input = view.dom.document.querySelector(
    'input[type="password"]',
  ) as unknown as HTMLInputElement

  assert.ok(input)
  assert.ok(view.buttons('Connect')[0]?.hasAttribute('disabled'))
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set?.call(
      input,
      '  pat-ficticia-1234567890abcdef  ',
    )
    input.dispatchEvent(
      new (globalThis.window as unknown as Window).Event('input', { bubbles: true }) as never,
    )
    await wait()
  })
  await view.click(view.buttons('Connect')[0])
  assert.deepEqual(calls.find(({ name }) => name === 'connect')?.args, [
    'team',
    'pat-ficticia-1234567890abcdef',
  ])
  await view.click(view.buttons('Open Calendly')[0])
  assert.equal(
    calls.find(({ name }) => name === 'open')?.args[0],
    'https://calendly.com/integrations/api_webhooks',
  )
  await view.unmount()
})

test('a Bot starts without access; turning it on lets it see, and each permission is one click', async () => {
  const view = await render({
    available: true,
    scopes: SCOPES,
    accounts: [
      account({
        bots: [{ botId: 'b2', effects: ['read'] }],
        orgAdmin: true,
        missingScopes: ['scheduling_links:write'],
      }),
    ],
  })

  assert.ok(view.text().includes('key ending in x9Z1'))
  assert.ok(view.text().includes('Mexerica uses only yours'))
  assert.ok(view.text().includes('cannot do this: create single-use links'))
  assert.ok(!view.text().includes('pat-'))
  const off = view.dom.document.querySelector('[aria-label="Allow Agenda to use Calendly"]')

  assert.equal(off?.getAttribute('aria-checked'), 'false')
  await view.click(off)
  assert.deepEqual(calls.find(({ name }) => name === 'setBot')?.args, [
    'team',
    'a1',
    'b1',
    ['read'],
  ])
  assert.ok(view.text().includes('Can use'))
  await view.unmount()
})

test('disconnecting asks first and tells the person the key still exists in Calendly', async () => {
  const view = await render({ available: true, scopes: SCOPES, accounts: [account()] })

  await view.click(view.dom.document.querySelector('[aria-label="Disconnect Calendly"]'))
  assert.ok(view.text().includes('The key still exists in Calendly'))
  assert.equal(calls.filter(({ name }) => name === 'disconnect').length, 0)
  const confirm = view.buttons('Disconnect').at(-1)

  await view.click(confirm)
  assert.deepEqual(calls.find(({ name }) => name === 'disconnect')?.args, ['team', 'a1'])
  await view.unmount()
})

test('a server that has Calendly off says who turns it on and offers no key field', async () => {
  const view = await render({ available: false, scopes: SCOPES, accounts: [] })

  assert.ok(view.text().includes('An administrator needs to turn on Calendly on this server.'))
  assert.equal(view.dom.document.querySelector('input[type="password"]'), null)
  await view.unmount()
})

test('every action asks first and then saves all four for that Bot only', async () => {
  const view = await render({
    available: true,
    scopes: SCOPES,
    accounts: [account({ bots: [{ botId: 'b2', effects: ['read'] }] })],
  })
  const everything = [...view.dom.document.querySelectorAll('[role="radio"]')].find(
    (radio) => radio.textContent?.trim() === 'Everything',
  )

  await view.click(everything)
  assert.equal(calls.filter(({ name }) => name === 'setBot').length, 0)
  assert.ok(view.text().includes('All actions of this account, including new ones'))
  assert.ok(
    view.text().includes('cancels meetings. Calendly e-mails the guests, and there is no undo.'),
  )
  assert.ok(view.text().includes('moves meetings to a new time and marks who did not show up.'))
  await view.click(view.buttons('Allow all actions')[0])
  assert.deepEqual(calls.find(({ name }) => name === 'setBot')?.args, [
    'team',
    'a1',
    'b2',
    ['read', 'create', 'edit', 'delete'],
  ])
  await view.unmount()
})

test('a key missing a permission says what Mexerica cannot do and opens Calendly', async () => {
  const view = await render({
    available: true,
    scopes: SCOPES,
    accounts: [account({ missingScopes: ['webhooks:write'] })],
  })

  assert.ok(
    view
      .text()
      .includes('Without them, Mexerica cannot do this: tell you when someone books or cancels.'),
  )
  assert.ok(view.buttons('Paste a new key').length > 0)
  await view.click(view.buttons('Open Calendly')[0])
  assert.equal(
    calls.find(({ name }) => name === 'open')?.args[0],
    'https://calendly.com/integrations/api_webhooks',
  )
  await view.unmount()
})

test('booking notices show one switch per kind; turning one off sends only that change', async () => {
  const switches = { booked: true, canceled: true, rescheduled: true }
  const view = await render({
    available: true,
    scopes: SCOPES,
    accounts: [account({ notices: { state: 'on', switches } })],
  })

  assert.ok(view.text().includes('Booking notices'))
  assert.ok(view.text().includes('Your phone and computer get a notice when this happens.'))
  const canceled = view.dom.document.querySelector(
    '[aria-label="Notices for Cancellations on Calendly"]',
  )

  assert.equal(canceled?.getAttribute('aria-checked'), 'true')
  await view.click(canceled)
  assert.deepEqual(calls.find(({ name }) => name === 'setNotices')?.args, [
    'team',
    'a1',
    { booked: true, canceled: false, rescheduled: true },
  ])
  await view.unmount()
})

test('an older server sends no notices and the section stays hidden; one that cannot receive says so', async () => {
  const old = await render({ available: true, scopes: SCOPES, accounts: [account()] })

  assert.ok(!old.text().includes('Booking notices'))
  await old.unmount()
  const view = await render({
    available: true,
    scopes: SCOPES,
    accounts: [
      account({
        notices: {
          state: 'unavailable',
          switches: { booked: true, canceled: true, rescheduled: true },
        },
      }),
    ],
  })

  assert.ok(view.text().includes('This server cannot receive notices from Calendly.'))
  assert.ok(
    view.dom.document
      .querySelector('[aria-label="Notices for New bookings on Calendly"]')
      ?.hasAttribute('disabled'),
  )
  await view.unmount()
})

test('a key without the notice permission keeps the notice switches off and says to paste a new key', async () => {
  const view = await render({
    available: true,
    scopes: SCOPES,
    accounts: [
      account({
        missingScopes: ['webhooks:write'],
        notices: { state: 'failed', switches: { booked: true, canceled: true, rescheduled: true } },
      }),
    ],
  })

  assert.ok(view.text().includes('Paused until you paste a new key.'))
  assert.ok(!view.text().includes('Mexerica tries again on its own'))
  const canceled = view.dom.document.querySelector(
    '[aria-label="Notices for Cancellations on Calendly"]',
  )

  assert.ok(canceled?.hasAttribute('disabled'))
  assert.equal(canceled?.getAttribute('aria-checked'), 'false')
  await view.unmount()
})
