import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { OfficialMcpProvider } from '../../../shared/mexerica/official-mcp'

const calls: { name: string; args: unknown[] }[] = []
let providers: OfficialMcpProvider[] | null = []
let revoked = true
let start: () => Promise<void> = async () => {}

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
    await start()
  },
  mexericaDisconnectOfficialMcp: async (...args: unknown[]) => {
    calls.push({ name: 'disconnect', args })

    return { revoked }
  },
  mexericaDisconnectOfficialMcpAccount: async (...args: unknown[]) => {
    calls.push({ name: 'disconnectAccount', args })
    const [, id, accountId] = args

    if (id === 'keepa') {
      providers =
        providers?.map((row) => {
          if (row.id !== id) return row
          const connections = row.connections?.filter((account) => account.id !== accountId) ?? []
          const { connection: _, ...remaining } = row

          return {
            ...remaining,
            connections,
            ...(connections[0] && { connection: connections[0] }),
          }
        }) ?? null
    }

    return { revoked: true }
  },
  mexericaRenameOfficialMcp: async (...args: unknown[]) => {
    calls.push({ name: 'rename', args })
  },
  mexericaSaveOfficialMcpAccessReview: async (...args: unknown[]) => {
    calls.push({ name: 'review', args })
  },
  mexericaSetOfficialMcpBot: async (...args: unknown[]) => {
    calls.push({ name: 'bot', args })
  },
  onOfficialMcpDeepLink: () => () => {},
}

mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({
    data: [
      { sessionId: 'bot-ana', title: 'Ana', avatar: 'robot', isOwner: true },
      { sessionId: 'bot-leo', title: 'Leo', avatar: 'robot', isOwner: true },
      { sessionId: 'chat-1', title: 'A chat', isOwner: true },
      { sessionId: 'bot-other', title: 'Not mine', avatar: 'robot', isOwner: false },
    ],
  }),
}))

mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: (props: {
    open: boolean
    title: string
    description: string
    onConfirm: () => void
  }) =>
    props.open
      ? createElement(
          'div',
          { 'data-confirm': props.title },
          props.description,
          createElement('button', { type: 'button', onClick: props.onConfirm }, 'Confirm'),
        )
      : null,
}))

mock.module('../../components/channels/channelParts', () => ({
  ChatIcon: (props: { title: string }) => createElement('i', { 'data-face': props.title }),
}))

mock.module('../../components/ui/alert-dialog', () => ({
  AppAlertDialog: (props: {
    open: boolean
    title: string
    description: React.ReactNode
    confirmLabel: string
    onConfirm: () => void
  }) =>
    props.open
      ? createElement(
          'div',
          { 'aria-label': props.title },
          props.description,
          createElement('button', { type: 'button', onClick: props.onConfirm }, props.confirmLabel),
        )
      : null,
}))

const { OFFICIAL_MCP_IDS, officialMcpName } = await import('../../../shared/mexerica/official-mcp')
const { OfficialMcpDialogs } = await import('./OfficialMcpCards')
const { OfficialMcpDetail } = await import('./OfficialMcpDetail')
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

let searching = false

function Grid() {
  const state = useOfficialMcpCards('team', () => true, [], searching)

  if (state.detail) {
    return createElement(
      'div',
      null,
      createElement(OfficialMcpDetail, { state, provider: state.detail }),
      createElement(OfficialMcpDialogs, { state }),
    )
  }

  return createElement(
    'div',
    null,
    ...[
      'sales',
      'social',
      'finance',
      'media',
      'document',
      'research',
      'infrastructure',
      'project-management',
      'source-control',
      'meetings',
    ].flatMap((category) => officialMcpCards(state, category).map(({ node }) => node)),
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

test('every official connector shows its own logo, never an initial', async () => {
  for (const id of OFFICIAL_MCP_IDS) {
    const view = await render([provider({ id, name: officialMcpName(id) })])

    assert.ok(view.dom.document.querySelector('img[src]'), `${id} has no logo`)
    assert.equal(view.dom.document.querySelector('[data-logo="initial"]'), null, id)
    await view.unmount()
  }
})

test('the cards say what the person needs to sign in', async () => {
  const needs = {
    conty: 'Needs a brand account with a subscription.',
    himetrica: 'Needs the Starter plan or higher.',
    dinzo: 'Needs the Premium or Ultra plan.',
  } as const
  const view = await render(
    (['conty', 'himetrica', 'dinzo'] as const).map((id) =>
      provider({ id, name: officialMcpName(id) }),
    ),
  )

  for (const text of Object.values(needs)) assert.ok(!view.text().includes(text), 'not on the card')
  await view.unmount()
  for (const [id, text] of Object.entries(needs)) {
    const name = officialMcpName(id as keyof typeof needs)
    const page = await render([provider({ id: id as keyof typeof needs, name })])

    await page.click(page.card(`Open ${name}`))
    assert.ok(page.text().includes(text), text)
    await page.unmount()
  }
})

test('a service where Bots also write leaves out that nothing is changed', async () => {
  for (const id of [
    'trello',
    'confluence',
    'clerk',
    'basecamp',
    'bitbucket',
    'mailchimp',
    'monday',
    'granola',
    'cal',
    'tally',
    'beehiiv',
    'googlesheets',
  ] as const) {
    const name = officialMcpName(id)
    const account = { ...connection, provider: id, id: 'a1', name }
    const page = await render([provider({ id, name, connections: [account], botAccess: true })])

    await page.click(page.card(`Open ${name}`))
    assert.ok(page.text().includes('You choose which Agents use each account.'))
    assert.equal(page.text().includes('nothing is changed in your account'), id === 'clerk')
    await page.unmount()
  }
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

  for (const name of ['Titanos', 'Otto Doti', 'Visor Finance'])
    assert.ok(view.text().includes(name), name)
  assert.ok(!view.text().includes('Higgsfield'), 'not offered here, so not in the list')
  assert.ok(view.text().includes('Connected · no Agent allowed'))
  assert.ok(view.text().includes('Connected · Agents allowed: 2'))
  assert.ok(!view.text().includes('Not available on this server yet'))
  await view.unmount()
})

test('an account stays in the list when its server stops offering the provider', async () => {
  const view = await render([
    provider({
      id: 'visor',
      name: 'Visor Finance',
      available: false,
      connection: { ...connection, provider: 'visor' },
    }),
  ])

  assert.ok(view.card('Open Visor Finance'))
  await view.unmount()
})

test('a provider the server has not turned on says what is missing and copies the request', async () => {
  searching = true
  const view = await render([provider({ id: 'titanos', name: 'Titanos', available: false })])

  await view.click(view.card('Open Titanos'))
  assert.equal(calls.filter(({ name }) => name === 'start').length, 0)
  assert.equal(view.dom.document.querySelector('[role="dialog"]'), null)
  assert.ok(view.text().includes('Not turned on yet'))
  assert.ok(
    view
      .text()
      .includes(
        'Whoever runs this server still has to turn on Titanos. Copy the request and send it to them. Then you sign in here with your own account.',
      ),
  )
  assert.equal(view.buttons('Connect').length, 0)
  const copied: string[] = []

  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  })
  await view.click(view.buttons('Copy request')[0])
  assert.deepEqual(copied, [
    'Please turn on Titanos on our Mexerica server, so I can sign in with my account.',
  ])
  assert.equal(view.buttons('Copied').length, 1)
  searching = false
  await view.unmount()
})

test('a click opens the page, never a sign-in, and Connect there signs in', async () => {
  const view = await render([provider({ id: 'titanos', name: 'Titanos' })])

  await view.click(view.card('Open Titanos'))
  assert.equal(calls.filter(({ name }) => name === 'start').length, 0)
  assert.equal(view.dom.document.querySelector('[role="dialog"]'), null)
  assert.ok(view.text().includes('Connected accounts'))
  await view.click(view.buttons('Connect')[0])
  assert.deepEqual(calls.find(({ name }) => name === 'start')?.args, [
    'team',
    'titanos',
    undefined,
    undefined,
  ])
  await view.unmount()
})

test('Neon says what to choose on its page, before Connect and with an account', async () => {
  const step = "On Neon's page, choose “One project” and keep Branches selected."
  const view = await render([provider({ id: 'neon', name: 'Neon', connections: [] })])

  assert.ok(!view.text().includes(step))
  await view.click(view.card('Open Neon'))
  assert.ok(
    view
      .text()
      .includes('Branches, databases and SQL in one Neon project. Agents can also make changes.'),
  )
  assert.ok(view.text().includes(step))
  await view.unmount()

  const other = await render([
    provider({
      id: 'neon',
      name: 'Neon',
      connection,
      connections: [{ ...connection, id: '1', name: 'Neon' }],
    }),
  ])

  await other.click(other.card('Open Neon'))
  assert.ok(other.text().includes(step))
  assert.ok(!other.text().includes('Agents only read'))
  await other.unmount()
})

test('a broad-only provider asks for the acceptance first, and only then signs in', async () => {
  const view = await render([provider({ id: 'helium10', name: 'Helium 10', broadOnly: true })])

  await view.click(view.card('Open Helium 10'))
  await view.click(view.buttons('Connect')[0])
  assert.equal(calls.filter(({ name }) => name === 'start').length, 0)
  assert.ok(view.text().includes('Broad permission'))
  const [continueButton] = view.buttons('Continue in the browser')

  assert.ok(continueButton?.hasAttribute('disabled'))
  await view.click(view.dom.document.querySelector('[role="checkbox"]')?.closest('label'))
  assert.ok(!view.buttons('Continue in the browser')[0]?.hasAttribute('disabled'))
  await view.click(view.buttons('Continue in the browser')[0])
  assert.deepEqual(calls.find(({ name }) => name === 'start')?.args, [
    'team',
    'helium10',
    true,
    undefined,
  ])
  await view.unmount()
})

test('a local disconnect explains that the person also needs to revoke access there', async () => {
  for (const id of ['tally', 'beehiiv'] as const) {
    const name = officialMcpName(id)
    const view = await render([provider({ id, name, connection: { ...connection, provider: id } })])

    await view.click(view.card(`Open ${name}`))
    await view.click(view.buttons('Disconnect')[0])
    assert.ok(view.text().includes(`Revoke access in ${name} too.`))
    await view.unmount()
  }
})

test('a disconnect the provider did not confirm tells the person to revoke it there too', async () => {
  revoked = false
  try {
    const view = await render([
      provider({ id: 'otto', name: 'Otto Doti', connection: { ...connection, provider: 'otto' } }),
    ])

    await view.click(view.card('Open Otto Doti'))
    assert.ok(view.text().includes('It works in your own conversations. Agents cannot use it yet.'))
    assert.equal(view.buttons('Connect another account').length, 0)
    await view.click(view.buttons('Disconnect')[0])
    assert.ok(view.dom.document.querySelector('[data-confirm="Disconnect Otto Doti?"]'))
    await view.click(view.buttons('Confirm')[0])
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

const account = (id: string, name: string, botIds: string[] = []) => ({
  ...connection,
  id,
  name,
  botIds,
  provider: 'titanos' as const,
})
const ONE = 'a'.repeat(24)
const TWO = 'b'.repeat(24)

test('a connected provider opens a page with every account, its name and its Bots', async () => {
  const accounts = [account(ONE, 'Titanos', ['bot-ana']), account(TWO, 'Loja Sul')]
  const view = await render([
    provider({ id: 'titanos', name: 'Titanos', connection: accounts[0], connections: accounts }),
  ])

  assert.ok(view.text().includes('2 accounts · Agents allowed: 1'))
  await view.click(view.card('Open Titanos'))
  assert.equal(view.dom.document.querySelector('[role="dialog"]'), null)
  assert.ok(view.text().includes('Loja Sul'))
  assert.ok(!view.text().includes('Not mine'))
  assert.ok(!view.text().includes('A chat'))
  const switches = [...view.dom.document.querySelectorAll('[role="switch"]')]

  assert.deepEqual(
    switches.map((item) => [item.getAttribute('aria-label'), item.getAttribute('aria-checked')]),
    [
      ['Allow Ana to use Titanos', 'true'],
      ['Allow Leo to use Titanos', 'false'],
      ['Allow Ana to use Loja Sul', 'false'],
      ['Allow Leo to use Loja Sul', 'false'],
    ],
  )
  await view.click(switches[3])
  assert.deepEqual(calls.find(({ name }) => name === 'bot')?.args, [
    'team',
    'titanos',
    TWO,
    'bot-leo',
    true,
  ])
  await view.click(view.buttons('Connect another account')[0])
  assert.deepEqual(calls.find(({ name }) => name === 'start')?.args, [
    'team',
    'titanos',
    undefined,
    { add: true },
  ])
  await view.unmount()
})

test('stopping a Bot, renaming and disconnecting act on that account only', async () => {
  const accounts = [account(ONE, 'Titanos', ['bot-ana']), account(TWO, 'Loja Sul')]
  const view = await render([
    provider({ id: 'titanos', name: 'Titanos', connection: accounts[0], connections: accounts }),
  ])

  await view.click(view.card('Open Titanos'))
  await view.click(view.dom.document.querySelector('[aria-label="Allow Ana to use Titanos"]'))
  assert.deepEqual(calls.find(({ name }) => name === 'bot')?.args, [
    'team',
    'titanos',
    ONE,
    'bot-ana',
    false,
  ])
  await view.click(view.dom.document.querySelector('button[aria-label="Rename Loja Sul"]'))
  const field = view.dom.document.querySelector('input[aria-label="Connection name"]')

  assert.ok(field)
  await act(async () => {
    Object.getOwnPropertyDescriptor(view.dom.HTMLInputElement.prototype, 'value')?.set?.call(
      field,
      'Loja Norte',
    )
    field.dispatchEvent(new view.dom.Event('input', { bubbles: true }))
    field.dispatchEvent(new view.dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await wait()
  })
  assert.deepEqual(calls.find(({ name }) => name === 'rename')?.args, [
    'team',
    'titanos',
    TWO,
    'Loja Norte',
  ])
  await view.click(view.dom.document.querySelector('button[aria-label="Disconnect Loja Sul"]'))
  await view.click(view.buttons('Confirm')[0])
  assert.deepEqual(calls.find(({ name }) => name === 'disconnectAccount')?.args, [
    'team',
    'titanos',
    TWO,
  ])
  await view.unmount()
})

test('an account that needs signing in again signs in that account', async () => {
  const accounts = [
    account(ONE, 'Titanos'),
    { ...account(TWO, 'Loja Sul'), status: 'reconnect' as const },
  ]
  const view = await render([
    provider({ id: 'titanos', name: 'Titanos', connection: accounts[0], connections: accounts }),
  ])

  await view.click(view.card('Open Titanos'))
  await view.click(view.buttons('Sign in again')[0])
  assert.deepEqual(calls.find(({ name }) => name === 'start')?.args, [
    'team',
    'titanos',
    undefined,
    { connection: TWO },
  ])
  await view.unmount()
})

const keepaAccount = { ...account(ONE, 'Loja de exemplo'), provider: 'keepa' as const }
const keepa = (connections: NonNullable<OfficialMcpProvider['connections']> = []) =>
  provider({
    id: 'keepa',
    name: 'Keepa',
    connections,
    ...(connections[0] && { connection: connections[0] }),
  })

test('Keepa unavailable shows a saved Bot permission as waiting, not as usable', async () => {
  const view = await render([
    { ...keepa([{ ...keepaAccount, botIds: ['bot-ana'] }]), available: false },
  ])

  try {
    await view.click(view.card('Open Keepa'))
    assert.ok(view.text().includes('Permission saved, not running yet'))
    assert.ok(!view.text().includes('Can use'))
    assert.ok(view.text().includes('Cannot use'))
    assert.ok(view.text().includes('Disconnect'))
  } finally {
    await view.unmount()
  }
})

test('Keepa shows the connected account and allows only the chosen Bot on that account', async () => {
  const view = await render([
    keepa([keepaAccount, { ...keepaAccount, id: TWO, name: 'Outra loja', botIds: ['bot-ana'] }]),
  ])

  try {
    await view.click(view.card('Open Keepa'))
    assert.ok(view.text().includes('Loja de exemplo'))
    assert.ok(view.text().includes('Connected'))
    assert.ok(view.text().includes('Cannot use'))
    const target = view.dom.document.querySelector(
      '[aria-label="Allow Leo to use Loja de exemplo"]',
    )

    assert.equal(target?.getAttribute('aria-checked'), 'false')
    await view.click(target)
    assert.deepEqual(calls.find(({ name }) => name === 'bot')?.args, [
      'team',
      'keepa',
      ONE,
      'bot-leo',
      true,
    ])
  } finally {
    await view.unmount()
  }
})

test('Keepa disconnects just the confirmed account, returning to the empty state', async () => {
  const view = await render([keepa([keepaAccount])])

  try {
    await view.click(view.card('Open Keepa'))
    await view.click(view.dom.document.querySelector('[aria-label="Disconnect Loja de exemplo"]'))
    assert.ok(view.dom.document.querySelector('[data-confirm="Disconnect Loja de exemplo?"]'))
    assert.ok(!calls.some(({ name }) => name === 'disconnectAccount'))
    await view.click(view.buttons('Confirm')[0])
    assert.deepEqual(calls.find(({ name }) => name === 'disconnectAccount')?.args, [
      'team',
      'keepa',
      ONE,
    ])
    assert.ok(view.text().includes('No account connected yet.'))
  } finally {
    await view.unmount()
  }
})

test('Keepa shows lost account access and disables new Bot access until sign-in', async () => {
  const view = await render([keepa([{ ...keepaAccount, status: 'reconnect' }])])

  try {
    await view.click(view.card('Open Keepa'))
    assert.ok(view.text().includes('Could not access this account'))
    const target = view.dom.document.querySelector(
      '[aria-label="Allow Leo to use Loja de exemplo"]',
    )

    assert.ok(target?.hasAttribute('disabled'))
    assert.equal(view.buttons('Sign in again').length, 1)
  } finally {
    await view.unmount()
  }
})

test('Keepa shows connection progress and explains the account limit', async () => {
  const reply = Promise.withResolvers<void>()

  start = () => reply.promise
  const view = await render([keepa()])

  try {
    await view.click(view.card('Open Keepa'))
    await view.click(view.buttons('Connect')[0])
    assert.ok(view.buttons('Connecting…')[0]?.hasAttribute('disabled'))
    assert.equal(
      view.dom.document.querySelector('[aria-live="polite"]')?.textContent,
      'Connecting…',
    )
    await act(async () => {
      reply.reject(
        new Error(
          `__ATLAS_API_ERROR__${JSON.stringify({ code: 'official_mcp_too_many', message: 'x' })}`,
        ),
      )
      await wait()
    })
    assert.deepEqual(calls.find(({ name }) => name === 'error')?.args, [
      'Could not connect Keepa',
      'You can connect up to 10 accounts of each service.',
    ])
    assert.equal(view.buttons('Connect').length, 1)
  } finally {
    reply.resolve()
    start = async () => {}
    await view.unmount()
  }
})

test('chooses a swap for one account, reviews both effects, and saves once on confirmation', async () => {
  const account = {
    ...connection,
    provider: 'titanos' as const,
    id: 'ac1',
    name: 'Shop',
    botIds: ['bot-ana'],
  }
  const page = await render([
    provider({ id: 'titanos', name: 'Titanos', connections: [account], botAccessReview: true }),
  ])

  await page.click(page.card('Open Titanos'))
  await page.click(page.dom.document.querySelector('[aria-label="Allow Ana to use Shop"]'))
  await page.click(page.dom.document.querySelector('[aria-label="Allow Leo to use Shop"]'))
  await page.click(page.buttons('Review changes')[0])
  assert.match(page.text(), /More access: Leo/)
  assert.match(page.text(), /Less access: Ana/)
  assert.equal(
    calls.some(({ name }) => name === 'review' || name === 'bot'),
    false,
  )
  await page.click(page.buttons('Save access')[0])
  assert.deepEqual(
    calls.filter(({ name }) => name === 'review'),
    [
      {
        name: 'review',
        args: [
          'team',
          'titanos',
          'ac1',
          {
            reviewedAt: connection.updatedAt,
            before: ['bot-ana'],
            after: ['bot-leo'],
          },
        ],
      },
    ],
  )
  await page.unmount()
})
