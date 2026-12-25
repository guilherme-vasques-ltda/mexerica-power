import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { LinearAccountView, LinearStatus } from '../../shared/mexerica/linear'
import type { CatalogConnection } from './composio/contract'
import type { ConnectionRenameChange } from './connection-names'
import type { ReactElement } from 'react'

const dom = new Window({ url: 'https://chat.test/' })
const linearAccount = (source: 'key' | 'oauth', id: string): LinearAccountView => ({
  id,
  source,
  name: 'Linear 1',
  linearUser: null,
  organization: null,
  tokenTail: source === 'key' ? 'X9z1' : null,
  status: 'active',
  canManage: true,
  bots: [],
  newBots: [],
  createdAt: '2026-12-19T00:00:00.000Z',
})
const linearStatus = (account: LinearAccountView): LinearStatus => ({
  version: 1,
  enabled: true,
  capabilities: {
    accounts: true,
    keys: true,
    oauth: true,
    workspace: true,
    grants: false,
    tools: true,
    projectLinks: true,
    links: true,
  },
  accounts: [account],
})
const notes: CatalogConnection = {
  id: 'cred1',
  toolkit: 'notes_app',
  serviceName: 'Notes',
  status: 'active',
  displayName: 'Notes 1',
  name: null,
  number: 1,
}

/** The rename the server gives: a refusal, or done when unset. */
let failure: Error | undefined
let accounts = (): Promise<unknown> => Promise.resolve(null)
let revision = 3
const sent: unknown[] = []
/** What stays on screen: a second message with the same words takes the place of the first. */
const messages = new Map<string, string>()

const answer = (sending: unknown) => {
  sent.push(sending)

  return failure ? Promise.reject(failure) : Promise.resolve()
}
const calls: Record<string, (...args: never[]) => Promise<unknown>> = {
  mexericaLinearList: () => accounts(),
  mexericaLinearRenameKey: () => answer('key'),
  atlasCatalogConnections: () => Promise.resolve([notes]),
  atlasRenameConnection: (_target: never, change: ConnectionRenameChange) =>
    answer(change.revision),
  atlasConnectionNames: () =>
    Promise.resolve([
      { id: 'cred1', displayName: 'Mine', name: 'Mine', number: 1, revision, editable: true },
    ]),
}
const pending = () =>
  new Promise<never>(() => {
    /* Any other request stays unanswered. */
  })

Object.assign(dom, {
  api: new Proxy({}, { get: (_target, key) => calls[String(key)] ?? pending }),
})
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('./connector-accounts/use-own-bots', () => ({ useOwnBots: () => [] }))
mock.module('../hooks/useTeamRole', () => ({ useTeamRole: () => 'MEMBER' }))
mock.module('./composio/ConnectionLogo', () => ({ ConnectionLogo: () => null }))
mock.module('./connectors/ConnectorSkills', () => ({ ConnectorSkills: () => null }))
const { toastManager } = await import('../components/ui/toast')
const { queryClient } = await import('../lib/query/client')
const { createRoot } = await import('react-dom/client')
const { LinearScreen } = await import('./linear/LinearPage')
const { CatalogServicePage } = await import('./composio/CatalogServicePage')

toastManager.add = (options) => {
  messages.set(String(options.id), `${String(options.title)} / ${String(options.description)}`)

  return String(options.id)
}

/** As Electron hands a rejection of the main process to the window. */
const overIpc = (message: string) =>
  new Error(`Error invoking remote method 'mexerica:rename': Error: ${message}`)
const refused = (code: string, message: string) =>
  overIpc(`__ATLAS_API_ERROR__${JSON.stringify({ code, message })}`)
const offline = () => overIpc('Mexerica backend request failed: fetch failed (trace abcdefgh…)')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))
let close = () => Promise.resolve()

afterEach(async () => {
  await close()
  queryClient.clear()
  failure = undefined
  revision = 3
  sent.length = 0
  messages.clear()
})

async function open(page: ReactElement) {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  close = async () => {
    await act(async () => root.unmount())
    document.body.innerHTML = ''
  }
  await act(async () =>
    root.render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>),
  )
  await settle()
}

const openLinear = (account: LinearAccountView) => {
  accounts = () => Promise.resolve(linearStatus(account))

  return open(<LinearScreen teamId="team" fallback={null} />)
}
const openCatalog = () =>
  open(
    <CatalogServicePage
      teamId="team"
      caps={{ catalog: true, connections: true }}
      slug="notes_app"
      name="Notes"
      keyed={false}
      busy={false}
      onAdd={() => undefined}
    />,
  )

async function rename(current: string) {
  const button = document.querySelector<HTMLElement>(`[aria-label="Rename ${current}"]`)

  assert.ok(button)
  await act(async () => button.click())
  const field = document.querySelector<HTMLInputElement>('[aria-label="Connection name"]')!

  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, 'Work')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  await settle()
}

const said = (reason: string) =>
  assert.deepEqual([...messages.values()], [`Could not rename connection / ${reason}`])

const viaLinear = linearAccount('oauth', 'oauth:cred1')
const withKey = linearAccount('key', 'key:0123456789abcdef01234567')

/** The code and the English text of the server, then the one reason the person reads. */
test.each([
  [viaLinear, 'connection_name_unavailable', 'taken', 'This name is already in use.'],
  [viaLinear, 'invalid_connection_name', 'bad', 'Use a name of 1 to 64 characters.'],
  [viaLinear, 'connection_not_found', 'gone', 'This Linear account is no longer connected.'],
  [withKey, 'linear_not_found', 'gone', 'This Linear account is no longer connected.'],
  [viaLinear, 'forbidden', 'Requires one of: EDITOR', 'You do not have access to this.'],
  [viaLinear, 'connection_names_disabled', 'not enabled', 'Try again in a moment.'],
] as const)(
  'Linear: a refused rename is said once (%#)',
  async (account, code, message, reason) => {
    failure = refused(code, message)
    await openLinear(account)
    await rename(account === withKey ? 'Linear 1' : 'Mine')
    said(reason)
  },
)

test('Linear: a name changed elsewhere is read again, so the next try works', async () => {
  failure = refused('connection_name_changed', 'The connection name has changed')
  await openLinear(viaLinear)
  revision = 4
  await rename('Mine')
  said('This connection changed in the meantime. Try again.')
  failure = undefined
  await rename('Mine')
  assert.deepEqual(sent, [3, 4])
})

test('Linear: with no answer, one message points at the connection and the page stays', async () => {
  failure = offline()
  await openLinear(withKey)
  // Reading the accounts again now would put the load error in place of the page.
  accounts = () => Promise.reject(refused('internal_error', 'down'))
  await rename('Linear 1')
  said('Check your connection and try again.')
  assert.ok(document.querySelector('[aria-label="Rename Linear 1"]'))
})

test.each([
  ['connection_name_unavailable', 'taken', 'This name is already in use.'],
  ['connection_name_changed', 'stale', 'This connection changed in the meantime. Try again.'],
])('Mexerica Plugins: a refused rename is said once (%s)', async (code, message, reason) => {
  failure = refused(code, message)
  await openCatalog()
  await rename('Mine')
  said(reason)
})
