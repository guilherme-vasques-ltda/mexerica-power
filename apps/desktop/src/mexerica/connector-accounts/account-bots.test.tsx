import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type {
  OfficialMcpConnection,
  OfficialMcpProvider,
} from '../../../shared/mexerica/official-mcp'
import type { OttoAccount } from '../../../shared/mexerica/otto'
import type { TodoistAccount, TodoistState } from '../../../shared/mexerica/todoist'
import type { OfficialMcpCardsState } from '../official-mcp/use-official-mcp-cards'
import type { ReactElement } from 'react'

const calls: unknown[][] = []
const signIns: unknown[] = []
const toConfirm = [
  { sessionId: 'ana', title: 'Ana', madeByOwner: true },
  { sessionId: 'bia', title: 'Bia', madeByOwner: false },
]
const note =
  (name: string) =>
  async (...args: unknown[]) => {
    calls.push([name, ...args])
  }

mock.module('../../api', () => ({
  api: { mexericaBotsToConfirm: async () => ({ version: 'v1', bots: toConfirm }) },
}))
mock.module('../../components/ui/toast', () => ({
  toast: { error: () => undefined, apiError: () => undefined, success: () => undefined },
}))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({
    data: toConfirm.map((bot) => ({ ...bot, avatar: 'robot', isOwner: true })),
  }),
}))
mock.module('../../components/channels/channelParts', () => ({
  ChatIcon: (props: { title: string }) => createElement('i', { 'data-face': props.title }),
}))
mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: (props: {
    open: boolean
    title: string
    confirmLabel: string
    onConfirm: () => void
  }) =>
    props.open
      ? createElement(
          'div',
          { role: 'alertdialog' },
          props.title,
          createElement('button', { type: 'button', onClick: props.onConfirm }, props.confirmLabel),
        )
      : null,
}))
mock.module('../connectors/ConnectorSkills', () => ({ ConnectorSkills: () => null }))
mock.module('../todoist/TodoistSync', () => ({ TodoistSync: () => null }))
mock.module('../todoist/TodoistProjects', () => ({ TodoistProjects: () => null }))

const windowApi = {
  mexericaOttoConnect: note('ottoConnect'),
  mexericaOttoSetNewBots: note('ottoNewBots'),
  mexericaTodoistStart: note('todoistStart'),
  mexericaTodoistSetNewBots: note('todoistNewBots'),
  mexericaSetOfficialMcpNewBots: note('officialNewBots'),
}

const { OttoPage } = await import('../otto/OttoPage')
const { TodoistPage } = await import('../todoist/TodoistPage')
const { OfficialMcpDetail } = await import('../official-mcp/OfficialMcpDetail')
const { queryClient } = await import('../../lib/query/client')
const wait = () => new Promise((resolve) => setTimeout(resolve, 30))

const official = (extra: Partial<OfficialMcpProvider> = {}) =>
  createElement(OfficialMcpDetail, {
    state: {
      teamId: 'team',
      busy: false,
      connecting: undefined,
      signIn: (...args: unknown[]) => signIns.push(args),
      disconnect: () => undefined,
    } as unknown as OfficialMcpCardsState,
    provider: {
      id: 'conty',
      name: 'Conty',
      available: true,
      broadOnly: false,
      botAccess: true,
      connections: [],
      ...extra,
    },
  })
const otto = (accounts: OttoAccount[] = [], botAccess = true) =>
  createElement(OttoPage, {
    teamId: 'team',
    state: { available: true, maxAccounts: 10, accounts, ...(botAccess && { botAccess }) },
  })
const todoist = (bots: TodoistAccount | null = null, extra: Partial<TodoistState> = {}) =>
  createElement(TodoistPage, {
    teamId: 'team',
    state: {
      available: true,
      botAccess: true,
      bots,
      sync: { available: true, account: null, lists: [], link: null },
      ...extra,
    },
  })

async function render(page: ReactElement) {
  queryClient.clear()
  calls.length = 0
  signIns.length = 0
  const dom = new Window()

  for (const [key, value] of Object.entries({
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
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(page))
  await act(wait)
  const find = (label: string) =>
    [...dom.document.querySelectorAll('button, [role="radio"]')].find(
      (each) => each.textContent?.trim() === label || each.getAttribute('aria-label') === label,
    )

  return {
    find,
    text: () => dom.document.body.textContent ?? '',
    click: async (label: string) => {
      for (let tries = 0; tries < 20 && !find(label); tries++) await act(wait)
      const button = find(label)

      assert.ok(button, label)
      await act(async () => {
        ;(button as unknown as HTMLElement).click()
        await wait()
      })
    },
    paste: async (value: string) => {
      const input = dom.document.querySelector(
        'input[type="password"]',
      ) as unknown as HTMLInputElement
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

      await act(async () => {
        setter?.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await wait()
      })
    },
    unmount: () => act(() => root.unmount()),
  }
}

const everyBot = {
  mode: 'all',
  botIds: ['ana', 'bia'],
  listVersion: 'v1',
  confirmAllActions: true,
}
const key = 'otk_exemplo_0000000000000'

test('an official connector asks who uses a new account before the sign-in', async () => {
  const view = await render(official())

  await view.click('Connect')
  assert.deepEqual(signIns, [])
  await view.click('Allow Bia to use Conty')
  await view.click('Allow and connect')
  assert.equal(signIns.length, 1)
  assert.deepEqual((signIns[0] as unknown[])[1], {
    add: true,
    bots: { ...everyBot, botIds: ['ana'] },
  })
  await view.unmount()
})

test('Otto asks before the key leaves, and canceling keeps it in the field', async () => {
  const view = await render(otto())

  await view.paste(key)
  await view.click('Connect')
  assert.deepEqual(calls, [])
  await view.click('Cancel')
  await view.click('Connect')
  await view.click('Allow and connect')
  assert.deepEqual(calls, [['ottoConnect', 'team', key, undefined, everyBot]])
  await view.unmount()
})

test('Todoist asks before the sign-in and says the projects are chosen apart', async () => {
  const view = await render(todoist())

  await view.click('Connect')
  assert.deepEqual(calls, [])
  await view.click('Selected Bots')
  await view.click('Connect without Bots')
  assert.deepEqual(calls, [
    ['todoistStart', 'team', 'bots', { mode: 'selected', botIds: [], confirmAllActions: true }],
  ])
  await view.unmount()
})

test('a server that does not take the choice connects as before', async () => {
  const provider = await render(official({ botAccess: undefined }))

  await provider.click('Connect')
  assert.deepEqual((signIns[0] as unknown[])[1], { add: true })
  await provider.unmount()
  const page = await render(otto([], false))

  await page.paste(key)
  await page.click('Connect')
  assert.deepEqual(calls, [['ottoConnect', 'team', key]])
  await page.unmount()
})

const connection: OfficialMcpConnection = {
  id: 'c1',
  name: 'Conty',
  status: 'active',
  scopes: ['read'],
  botIds: [],
  newBots: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
}
const ottoAccount: OttoAccount = {
  id: 'o1',
  name: 'Otto',
  status: 'active',
  accountName: 'Ana Souza',
  accountEmail: 'ana@example.com',
  networks: [],
  pages: [],
  canPublish: true,
  botIds: [],
  newBots: false,
  createdAt: '2026-12-01T00:00:00.000Z',
}
const todoistAccount: TodoistAccount = {
  email: 'ana@example.com',
  name: 'Ana Souza',
  status: 'active',
  readOnly: false,
  bots: [],
  newBots: false,
  allProjects: false,
  projectIds: [],
}
const label = 'Let new Bots use this account'

for (const [name, page, on, off] of [
  [
    'official',
    (newBots?: boolean) => official({ connections: [{ ...connection, newBots }] }),
    ['officialNewBots', 'team', 'conty', 'c1', true],
    ['officialNewBots', 'team', 'conty', 'c1', false],
  ],
  [
    'Otto',
    (newBots?: boolean) => otto([{ ...ottoAccount, newBots }]),
    ['ottoNewBots', 'team', 'o1', true],
    ['ottoNewBots', 'team', 'o1', false],
  ],
  [
    'Todoist',
    (newBots?: boolean) => todoist({ ...todoistAccount, newBots }),
    ['todoistNewBots', 'team', true],
    ['todoistNewBots', 'team', false],
  ],
] as const) {
  test(`${name}: opening an account to the Bots made later asks first; closing does not`, async () => {
    const closed = await render(page(false))

    await closed.click(label)
    assert.deepEqual(calls, [])
    await closed.click('Allow')
    assert.deepEqual(calls, [on])
    await closed.unmount()
    const open = await render(page(true))

    await open.click(label)
    assert.deepEqual(calls, [off])
    await open.unmount()
    const older = await render(page(undefined))

    assert.equal(older.find(label), undefined)
    await older.unmount()
  })
}
