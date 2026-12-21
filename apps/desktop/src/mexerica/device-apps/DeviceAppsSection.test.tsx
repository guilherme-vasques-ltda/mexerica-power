import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentDevice } from '../../api/device-types'
import type { AppSelectOption } from '../../components/ui/select'
import type { UserInfo } from '../../types'
import type { DeviceAppGrant, LocalDeviceApps, ThisMac } from './contract'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

mock.module('../../components/sidebar/agentSessions', () => ({
  agentSessionsQuery: (teamId: string) => ({
    queryKey: ['test-bots', teamId],
    queryFn: async () => [
      { sessionId: 'first', title: 'Planner', avatar: 'a', isOwner: true, teamId },
      { sessionId: 'second', title: 'Helper', avatar: 'b', isOwner: true, teamId },
      { sessionId: 'shared', title: 'Shared', avatar: 'c', isOwner: false, teamId },
      { sessionId: 'group', title: 'Group', avatar: 'd', group: true, teamId },
      { sessionId: 'other', title: 'Wrong team', avatar: 'e', isOwner: true, teamId: 'foreign' },
      { sessionId: 'unknown', title: 'Unverified owner', avatar: 'f', teamId },
    ],
  }),
}))
mock.module('../berga/queries', () => ({ useBergaChatId: () => undefined }))
mock.module('./DestinationList', () => ({ DestinationList: () => null }))
mock.module('../../components/ui/select', () => ({
  AppSelect: ({
    value,
    options,
    ariaLabel,
    onValueChange,
  }: {
    value: string
    options: AppSelectOption[]
    ariaLabel: string
    onValueChange: (value: string) => void
  }) => (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}))

const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const { DeviceAppsSection } = await import('./DeviceAppsSection')

const computer = (
  deviceId: string,
  label: string,
  online?: boolean,
  ownerUserId = 'account-a',
): AgentDevice => ({ deviceId, label, online, ownerUserId, access: 'owner', platform: 'darwin' })
const local = computer('here', 'Local inventory label', true)
const studio = computer('studio', 'Studio', true)
const portable = computer('portable', 'Portable', false)
const older = computer('older', 'Older', undefined)
const shared = {
  ...computer('shared', 'Teammate computer', true, 'account-b'),
  access: 'manage' as const,
}
const permission = (deviceId: string): DeviceAppGrant => ({
  botId: 'first',
  deviceId,
  app: 'calendar',
  access: 'read',
})

let root: ReturnType<typeof createRoot> | undefined
const reads: string[] = []
const writes: unknown[] = []
const html = () => dom.document.body.textContent ?? ''
const otherDevices = () =>
  [...dom.document.querySelectorAll('li h3')].map((node) => node.textContent)
const access = (apps: ThisMac['apps'] = { calendar: 'authorized', contacts: 'unsupported' }) => ({
  deviceId: 'here',
  apps,
})
const fixture = () => ({
  list: async (_teamId: string): Promise<AgentDevice[]> => [local],
  grants: async (bot: string) =>
    bot === 'first' ? [permission('here'), permission('studio')] : [],
  status: async (): Promise<LocalDeviceApps> => access(),
})
let stubs = fixture()

Object.assign(dom, {
  api: {
    deviceGetIdentity: async () => ({ deviceId: 'here' }),
    boxListDevices: async ({ teamId }: { teamId: string }) => {
      reads.push(teamId)

      return { devices: await stubs.list(teamId) }
    },
    mexericaDeviceAppsCapabilities: async () => ({
      apps: [
        { app: 'calendar', platforms: ['macos'], write: true },
        { app: 'contacts', platforms: ['macos'], write: false },
      ],
    }),
    mexericaDeviceAppsThisMac: () => stubs.status(),
    mexericaDeviceAppsGrants: (botId: string) => stubs.grants(botId),
    mexericaDeviceAppsSetGrant: async (input: unknown) => writes.push(input),
  },
})

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function until(check: () => boolean) {
  for (let attempt = 0; attempt < 30 && !check(); attempt++) await flush()
  assert.ok(check(), html())
}

async function show(teamId = 'team-a', account = 'account-a', mac = true) {
  root ??= createRoot(dom.document.body as unknown as HTMLElement)
  await act(() =>
    root?.render(
      <CurrentUserContext.Provider value={{ id: account } as UserInfo}>
        <DeviceAppsSection teamId={teamId} settings mac={mac} />
      </CurrentUserContext.Provider>,
    ),
  )
}

afterEach(async () => {
  await act(() => root?.unmount())
  root = undefined
  queryClient.clear()
  reads.length = 0
  writes.length = 0
  stubs = fixture()
})

test('one computer: renders just the local panel and confirmed apps', async () => {
  await show()
  await until(() => html().includes('Right now Planner can use: Calendar.'))
  assert.deepEqual(otherDevices(), [])
  assert.match(html(), /This computer/)
  assert.doesNotMatch(
    html(),
    /Local inventory label|Contacts|Teammate computer|Wrong team|Shared|Group|Unverified owner/,
  )
  const revoke = [...dom.document.querySelectorAll<HTMLElement>('[role="radio"]')].find(
    (item) => item.textContent === 'No access',
  )

  assert.ok(revoke)
  await act(() => revoke.click())
  await until(() => writes.length === 1)
  assert.deepEqual(writes, [{ deviceId: 'here', botId: 'first', app: 'calendar', access: 'none' }])
  assert.deepEqual(reads, ['team-a'])
})

test('remote inventory is read-only and does not infer OS support or access from saved grants', async () => {
  stubs.list = async () => [local, studio, portable, older, shared]
  await show()
  await until(() => otherDevices().length === 3 && html().includes('Right now Planner'))
  assert.deepEqual(otherDevices(), ['Studio', 'Portable', 'Older'])
  const remote = [...dom.document.querySelectorAll('li')].filter((node) => node.querySelector('h3'))

  assert.match(remote[0].textContent ?? '', /Online.*Could not verify compatible apps/)
  assert.doesNotMatch(remote[0].textContent ?? '', /Calendar|No app access/)
  assert.match(
    remote[1].textContent ?? '',
    /Offline.*Could not verify compatible apps.*No app access/,
  )
  assert.doesNotMatch(remote[2].textContent ?? '', /Offline|Online/)
  assert.ok(remote.every((node) => !node.querySelector('button, a, select, input')))

  const picker = dom.document.querySelector('select[aria-label="Bot you are setting up"]')

  assert.ok(picker instanceof dom.HTMLSelectElement)
  await act(() => {
    picker.value = 'second'
    picker.dispatchEvent(new dom.Event('change', { bubbles: true }))
  })
  await until(() => (remote[0].textContent ?? '').includes('No app access for this Bot.'))
  assert.doesNotMatch(html(), /Right now Planner/)
  assert.deepEqual(writes, [])
})

test('team and account change clear visible devices and ignore the pending old scope', async () => {
  const previous = Promise.withResolvers<AgentDevice[]>()

  stubs.list = async (teamId) =>
    teamId === 'team-a'
      ? previous.promise
      : [local, portable, computer('mine', 'Account B', true, 'account-b')]
  await show()
  assert.match(html(), /Loading/)
  await show('team-b')
  await until(() => otherDevices().includes('Portable'))
  await act(() => previous.resolve([local, studio]))
  await flush()
  assert.deepEqual(otherDevices(), ['Portable'])

  await show('team-b', 'account-b')
  assert.doesNotMatch(html(), /Portable|Studio/)
  await until(() => otherDevices().includes('Account B'))
  assert.deepEqual(otherDevices(), ['Account B'])
  assert.deepEqual(reads, ['team-a', 'team-b', 'team-b'])
})

test('disconnected devices disappear, and a failed refresh does not present stale devices', async () => {
  stubs.list = async () => [local, portable]
  await show()
  await until(() => otherDevices().includes('Portable'))
  stubs.list = async () => [local]
  await act(() =>
    queryClient.invalidateQueries({
      queryKey: ['team', 'team-a', 'mexerica-device-apps', 'computers'],
    }),
  )
  await until(() => otherDevices().length === 0)
  stubs.list = async () => {
    throw new Error('fictitious transport error')
  }
  await act(() =>
    queryClient.invalidateQueries({
      queryKey: ['team', 'team-a', 'mexerica-device-apps', 'computers'],
    }),
  )
  await until(() => html().includes('Could not load computers.'))
  assert.doesNotMatch(html(), /fictitious transport error/)
  assert.match(html(), /Retry/)
})

test('no compatible apps, unknown compatibility, and a grant lookup failure stay distinct', async () => {
  stubs.status = async () => access({ calendar: 'unsupported', contacts: 'unsupported' })
  await show()
  await until(() => html().includes('No compatible apps.'))
  stubs.status = async () => access({ contacts: 'unsupported' })
  stubs.grants = async () => {
    throw new Error('fictitious grant error')
  }
  await act(() => queryClient.invalidateQueries())
  await until(
    () =>
      html().includes('Could not verify compatible apps.') &&
      html().includes('Could not load app access.'),
  )
  assert.doesNotMatch(html(), /No compatible apps|No app access|fictitious grant error/)
})

test('a Desktop without the local Mac integration still displays confirmed owned computers', async () => {
  stubs.list = async () => [local, studio]
  stubs.status = async () => ({ unsupported: true })

  await show('team-a', 'account-a', false)
  await until(
    () => otherDevices().includes('Studio') && html().includes('This computerNo compatible apps'),
  )
  assert.doesNotMatch(html(), /Calendar/)
})
