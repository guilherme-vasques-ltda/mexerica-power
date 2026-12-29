import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { CatalogPlugin } from '../../../../shared/mexerica/plugin-catalog'
import type { Snapshot } from '../contract'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')

type CatalogQuery = {
  data?: { available: false } | { available: true; plugins: CatalogPlugin[] }
  isPending: boolean
  isError: boolean
  refetch: () => Promise<unknown>
}
let catalog: CatalogQuery = {
  data: { available: false },
  isPending: false,
  isError: false,
  refetch: async () => {},
}
let snapshot: Snapshot = { destinations: [], plans: [], providers: ['capy'] }
const opened: string[] = []
const selected: string[] = []

mock.module('./../queries', () => ({
  usePluginCatalog: () => catalog,
  usePlugins: () => ({
    data: snapshot,
    error: null,
    isPending: false,
    refetch: () => Promise.resolve(),
    mutation: { isPending: false, error: null, refusal: null, mutateAsync: async () => {} },
  }),
}))
mock.module('../../projects/queries', () => ({ useServerProjects: () => [] }))
mock.module('../../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: [] }),
}))
mock.module('../../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => void opened.push(href),
}))

let mailAccounts: {
  id: string
  address: string
  provider?: 'gmail'
  status?: 'connected' | 'reconnect'
  off?: boolean
}[] = []

Object.assign(dom, {
  api: { mexericaMail: async () => ({ accounts: mailAccounts }) },
})

const { PluginsPage } = await import('../PluginsPage')
const { forgetMailAsk, mailAccountsAsked } = await import('../../mail/page')
const { queryClient } = await import('../../../lib/query/client')
const { createWorkspaceTab } = await import('../../../app/workspaceTabFactory')
const { createWorkspaceState, selectMainPageTab } =
  await import('../../../app/workspace/store/workspaceState')
const { createWorkspaceStore } = await import('../../../app/workspace/store/workspaceStore')
const { useTabViewSetters } = await import('../../../app/workspace/useTabViewSetters')

const plugin = (over: Partial<CatalogPlugin>): CatalogPlugin => ({
  id: 'mexerica.gmail',
  name: 'Gmail',
  description: 'Gives a bot access to the Gmail accounts its owner allows.',
  version: '1.0.0',
  origin: 'builtin',
  kind: ['connector'],
  state: 'available',
  ...over,
})
const ready = (...plugins: CatalogPlugin[]): CatalogQuery => ({
  data: { available: true, plugins },
  isPending: false,
  isError: false,
  refetch: async () => {},
})

async function render() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(PluginsPage, {
        teamId: 'team',
        userId: 'ana',
        onSelectPage: (page) => void selected.push(page),
      }),
    ),
  )

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}
const buttons = (container: { querySelectorAll: (s: string) => ArrayLike<unknown> }) =>
  Array.from(container.querySelectorAll('button')) as HTMLButtonElement[]
const tab = (container: Parameters<typeof buttons>[0], name: string) =>
  buttons(container).find(
    (item) => item.getAttribute('role') === 'tab' && item.textContent?.startsWith(name),
  )!

test('an unannounced catalog stays hidden and a pending one withholds counts', async () => {
  const states: CatalogQuery[] = [
    { data: { available: false }, isPending: false, isError: false, refetch: async () => {} },
    { isPending: true, isError: false, refetch: async () => {} },
  ]

  for (const state of states) {
    catalog = state
    const view = await render()

    try {
      assert.equal(
        Boolean(tab(view.container, 'Installed').querySelector('.plugin-tab-count')),
        !state.isPending,
      )
      assert.doesNotMatch(view.container.textContent ?? '', /Mexerica Plugins|platform/)
      assert.equal(view.container.querySelector('.platform-status'), null)
    } finally {
      await view.close()
    }
  }
})

test('an announced catalog adds one card per plugin without its own tile, with no internal text', async () => {
  catalog = ready(
    plugin({ id: 'mexerica.capy', name: 'Capy', kind: ['delegation'] }),
    plugin({ id: 'mexerica.whatsapp', name: 'WhatsApp', kind: ['channel'] }),
    plugin({}),
    plugin({ id: 'mexerica.gmail', name: 'Gmail duplicate' }),
  )
  const view = await render()

  try {
    const page = view.container.textContent ?? ''

    assert.match(page, /Mexerica Plugins/)
    assert.equal(view.container.querySelectorAll('.platform-status').length, 1)
    const names = Array.from(view.container.querySelectorAll('.plugin-tile-name')).map(
      (item) => item.textContent,
    )

    assert.equal(names.filter((name) => name === 'Gmail').length, 1)
    assert.doesNotMatch(
      view.container.querySelector('section[aria-label="Mexerica Plugins"]')?.textContent ?? 'x',
      /mexerica\.|nuphos|mcp__|engine|runtime/iu,
    )
  } finally {
    await view.close()
  }
})

test('detail is read only, names the state, and opens the old setup instead of adding one', async () => {
  catalog = ready(plugin({ state: 'unavailable' }))
  const view = await render()

  try {
    await act(() => tab(view.container, 'Available').click())
    const details = buttons(view.container).find((item) => item.textContent === 'Details')!

    details.focus()
    await act(() => details.click())
    const dialog = dom.document.body.textContent ?? ''

    assert.match(dialog, /Turned off/)
    assert.match(dialog, /Not turned on for your team/)
    assert.equal(dom.document.body.querySelector('[role="switch"]'), null)
    await act(() =>
      buttons(dom.document.body)
        .find((item) => item.textContent === 'Open connectors')!
        .click(),
    )
    assert.equal(opened.length, 1)
    assert.match(opened[0]!, /integrations|connectors/)
  } finally {
    await view.close()
  }
})

const email = (state: CatalogPlugin['state']) =>
  plugin({ id: 'mexerica.mail', name: 'E-mail', description: '', kind: ['page'], state })

async function openDetails(container: Parameters<typeof buttons>[0]) {
  const details = buttons(container).find((item) => item.textContent === 'Details')!

  await act(async () => details.click())
}

const dialogText = () => dom.document.body.querySelector('[role="dialog"]')?.textContent ?? ''

const action = (label: string) =>
  buttons(dom.document.body).find((item) => item.textContent === label)

test('E-mail turned on lists its accounts and leads to the page that already exists', async () => {
  catalog = ready(email('available'))
  mailAccounts = [{ id: 'a', address: 'ana@example.com' }]
  const view = await render()

  try {
    await openDetails(view.container)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    assert.match(dom.document.body.textContent ?? '', /ana@example\.com/)
    assert.doesNotMatch(dialogText(), /Connect an account/)
    // The main action closes the dialog's row of buttons.
    assert.deepEqual(
      buttons(dom.document.body)
        .map((item) => item.textContent)
        .slice(-2),
      ['Set up', 'Open Email'],
    )
    selected.length = 0
    await act(() => action('Open Email')!.click())
    assert.equal(mailAccountsAsked(), false)
    await act(() => action('Set up')!.click())
    assert.equal(mailAccountsAsked(), true)
    assert.deepEqual(selected, ['team.mail', 'team.mail'])
  } finally {
    forgetMailAsk()
    await view.close()
  }
})

test('E-mail turned on with no account says so', async () => {
  catalog = ready(email('available'))
  mailAccounts = []
  queryClient.clear()
  const view = await render()

  try {
    await openDetails(view.container)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    const dialog = dialogText()

    assert.match(dialog, /No account connected yet\./)
    assert.doesNotMatch(dialog, /Ready to use|Agent/)
    assert.equal(action('Open Email'), undefined)
    assert.ok(action('Set up'))
  } finally {
    await view.close()
  }
})

test('E-mail turned off offers only to set it up, and unavailable offers nothing', async () => {
  for (const [state, setUp] of [
    ['unavailable', true],
    ['error', false],
  ] as const) {
    catalog = ready(email(state))
    const view = await render()

    try {
      await act(() => tab(view.container, 'Available').click())
      await openDetails(view.container)
      assert.equal(action('Open Email'), undefined)
      assert.equal(Boolean(action('Set up')), setUp)
      assert.equal(action('Open connectors'), undefined)
      if (state === 'unavailable') assert.doesNotMatch(dialogText(), /Agent/)
    } finally {
      await view.close()
    }
  }
})

test('an unavailable plugin reads as unavailable, an empty catalog says so, an error is a plain sentence', async () => {
  catalog = ready(plugin({ state: 'error' }))
  let view = await render()

  try {
    await act(() => tab(view.container, 'Available').click())
    assert.match(view.container.textContent ?? '', /Unavailable/)
  } finally {
    await view.close()
  }
  catalog = ready()
  view = await render()
  try {
    assert.match(view.container.textContent ?? '', /No Mexerica Plugins to show yet\./)
  } finally {
    await view.close()
  }
  let retried = 0

  catalog = {
    isPending: false,
    isError: true,
    refetch: async () => {
      retried += 1
    },
  }
  view = await render()
  try {
    const alert = view.container.querySelector('[role="alert"]')

    assert.match(alert?.textContent ?? '', /Could not load Mexerica Plugins/)
    await act(() =>
      buttons(view.container)
        .find((item) => item.textContent === 'Try again')!
        .click(),
    )
    assert.equal(retried, 1)
  } finally {
    await view.close()
  }
})

test('an account that has to be connected again does not read as ready', async () => {
  catalog = ready(email('available'))
  mailAccounts = [{ id: 'a', address: 'ana@example.com', status: 'reconnect' }]
  queryClient.clear()
  const view = await render()

  try {
    await openDetails(view.container)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    const dialog = dialogText()

    assert.match(dialog, /ana@example\.com · Reconnect needed/)
    assert.doesNotMatch(dialog, /Ready to use/)
    assert.ok(action('Set up'))
  } finally {
    await view.close()
  }
})

test('a Gmail switched off does not read as ready, and one that works beside it does', async () => {
  const off = { id: 'a', address: 'ana@example.com', provider: 'gmail' as const, off: true }

  catalog = ready(email('available'))
  for (const [accounts, usable] of [
    [[off], false],
    [[off, { id: 'b', address: 'bo@example.com' }], true],
  ] as const) {
    mailAccounts = [...accounts]
    queryClient.clear()
    const view = await render()

    try {
      await openDetails(view.container)
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
      assert.match(dialogText(), /ana@example\.com · Turned off/)
      assert.equal(/Ready to use/.test(dialogText()), usable)
      assert.equal(/Gmail is turned off for you in this team\./.test(dialogText()), !usable)
    } finally {
      await view.close()
    }
  }
})

test('Back from the E-mail page the card opened returns to Plugins', async () => {
  const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'
  const store = createWorkspaceStore(createWorkspaceState(), { createTab: createWorkspaceTab })
  const current = () => selectMainPageTab(store.getState())!
  const show = (active: string) => store.actions.openMainPage(TEAM, (tab) => ({ ...tab, active }))

  store.actions.retainTeams([TEAM], TEAM)
  show('team.inbox')
  show('team.plugins')

  // The page changes through the same setter the workspace hands its pages.
  function Page() {
    const { onSelectActive } = useTabViewSetters(current().id, store.actions.updateTab)

    return createElement(PluginsPage, {
      teamId: TEAM,
      userId: 'ana',
      onSelectPage: onSelectActive,
    })
  }

  catalog = ready(email('available'))
  mailAccounts = [{ id: 'a', address: 'ana@example.com' }]
  queryClient.clear()
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(() => root.render(createElement(Page)))
    await openDetails(container as never)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    await act(() => action('Open Email')!.click())
    assert.equal(current().active, 'team.mail')

    store.actions.stepSurface(-1)

    assert.equal(current().active, 'team.plugins')
  } finally {
    forgetMailAsk()
    await act(() => root.unmount())
    container.remove()
  }
})

test('Available lists the whole catalog: missing first, the rest marked and opening the same panel', async () => {
  snapshot = {
    destinations: [
      {
        id: 'd1',
        name: 'Website',
        target: { provider: 'capy' },
        grants: {},
        detail: '',
        actions: [],
      } as unknown as Snapshot['destinations'][number],
    ],
    plans: [],
    providers: ['capy', 'devin'],
  }
  catalog = ready(email('available'), plugin({ state: 'unavailable' }))
  queryClient.clear()
  const view = await render()

  try {
    const count = (name: string) =>
      Number(tab(view.container, name).querySelector('.plugin-tab-count')?.textContent)
    const tiles = (label: string) =>
      Array.from(
        view.container.querySelectorAll(`section[aria-label="${label}"] .plugin-tile-name`),
      ).map((item) => item.textContent)

    await act(() => tab(view.container, 'Available').click())
    assert.deepEqual(tiles('Services'), ['Devin', 'Capy'])
    assert.deepEqual(tiles('Mexerica Plugins'), ['Gmail', 'Email'])
    assert.equal(count('Available'), view.container.querySelectorAll('.plugin-tile').length)
    assert.ok(count('Available') > count('Installed'))
    assert.equal(view.container.querySelector('[role="switch"]'), null)
    await act(() => action('Connected')!.click())
    assert.match(dialogText(), /Capy · Website/)
  } finally {
    snapshot = { destinations: [], plans: [], providers: ['capy'] }
    await view.close()
  }
})

test('without a local bridge Updates reports lack of support instead of success', async () => {
  catalog = ready()
  const view = await render()

  try {
    const updates = tab(view.container, 'Updates')

    await act(() => updates.click())
    assert.equal(updates.querySelector('.plugin-tab-count'), null)
    assert.match(view.container.textContent ?? '', /Not available on this computer/)
    assert.doesNotMatch(view.container.textContent ?? '', /Everything is up to date/)
  } finally {
    await view.close()
  }
})
