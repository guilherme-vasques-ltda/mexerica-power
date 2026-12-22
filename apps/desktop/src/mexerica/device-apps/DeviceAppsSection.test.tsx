import assert from 'node:assert/strict'

import { focusManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AppSelectOption } from '../../components/ui/select'
import type { UserInfo } from '../../types'
import type {
  AccountDevice,
  DeviceAppGrant,
  LocalDeviceApps,
  PersonalComputer,
  ThisMac,
} from './contract'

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

const computer = (deviceId: string, label: string, online?: boolean): PersonalComputer => ({
  deviceId,
  label,
  online,
})
const studio = computer('studio', 'Studio', true)
const portable = computer('portable', 'Portable', false)
const older = computer('older', 'Older', undefined)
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
  list: async (_teamId: string, _userId: string): Promise<PersonalComputer[]> => [],
  version: 1 as number | undefined,
  devices: async (): Promise<AccountDevice[]> => [],
  accountDevices: undefined as number | undefined,
  grants: async (bot: string) =>
    bot === 'first' ? [permission('here'), permission('studio')] : [],
  status: async (): Promise<LocalDeviceApps> => access(),
})
let stubs = fixture()

Object.assign(dom, {
  api: {
    boxListDevices: async () => {
      throw new Error('The shared inventory must not be read')
    },
    mexericaDeviceAppsPersonalComputers: async (teamId: string, userId: string) => {
      reads.push(`${teamId}:${userId}`)

      return stubs.list(teamId, userId)
    },
    mexericaDeviceAppsAccountDevices: async (teamId: string, userId: string) => {
      reads.push(`devices:${teamId}:${userId}`)

      return stubs.devices()
    },
    mexericaDeviceAppsCapabilities: async () => ({
      personalComputers: stubs.version,
      accountDevices: stubs.accountDevices,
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

const computersGroup = () => dom.document.querySelector('[role="group"][aria-labelledby]')
const computerAction = (label: string) =>
  [...(computersGroup()?.querySelectorAll('button') ?? [])].find(
    (button) => button.textContent === label,
  )

async function requestComputers(label = 'Load') {
  await until(() => Boolean(computerAction(label)))
  await act(() => computerAction(label)?.click())
}

afterEach(async () => {
  await act(() => root?.unmount())
  root = undefined
  queryClient.clear()
  focusManager.setFocused(undefined)
  reads.length = 0
  writes.length = 0
  stubs = fixture()
})

test('one computer: renders just the local panel and confirmed apps', async () => {
  await show()
  await until(() => html().includes('Right now Planner can use: Calendar.'))
  assert.deepEqual(reads, [])
  await requestComputers()
  await until(() => html().includes('No computer available'))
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
  assert.deepEqual(reads, ['team-a:account-a'])
})

test('remote list is read-only and does not infer OS support or access from saved grants', async () => {
  stubs.list = async () => [studio, portable, older]
  await show()
  await requestComputers()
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
  const previousTeam = Promise.withResolvers<PersonalComputer[]>()
  const previousAccount = Promise.withResolvers<PersonalComputer[]>()

  stubs.list = async (teamId, userId) => {
    if (teamId === 'team-a') return previousTeam.promise
    if (userId === 'account-a') return previousAccount.promise

    return [computer('mine', 'Account B', true)]
  }
  await show()
  await requestComputers()
  await until(() => reads.length === 1)
  await show('team-b')
  await requestComputers()
  await until(() => reads.length === 2)
  await act(() => previousTeam.resolve([studio]))
  await flush()
  assert.deepEqual(otherDevices(), [])

  await show('team-b', 'account-b')
  await act(() => previousAccount.resolve([portable]))
  assert.doesNotMatch(html(), /Portable|Studio/)
  await requestComputers()
  await until(() => otherDevices().includes('Account B'))
  assert.deepEqual(otherDevices(), ['Account B'])
  assert.deepEqual(reads, ['team-a:account-a', 'team-b:account-a', 'team-b:account-b'])
})

test('returning to the same team never reuses its pending read or shows data after refusal', async () => {
  const previousA = Promise.withResolvers<PersonalComputer[]>()
  const previousB = Promise.withResolvers<PersonalComputer[]>()
  const returningA = Promise.withResolvers<PersonalComputer[]>()
  const fresh = computer('fresh', 'Fresh after retry', true)
  let visits = 0

  stubs.list = async (teamId) => {
    if (teamId === 'team-b') return previousB.promise
    visits += 1
    if (visits === 1) return previousA.promise
    if (visits === 2) return returningA.promise

    return [fresh]
  }
  await show()
  await requestComputers()
  await until(() => reads.length === 1)
  await show('team-b')
  await requestComputers()
  await until(() => reads.length === 2)
  await show()
  await until(() => Boolean(computerAction('Load')))
  assert.deepEqual(reads, ['team-a:account-a', 'team-b:account-a'])
  assert.deepEqual(otherDevices(), [])

  await requestComputers()
  await until(() => reads.length === 3)
  await act(() => previousB.resolve([portable]))
  assert.deepEqual(otherDevices(), [])
  assert.match(computersGroup()?.textContent ?? '', /Loading/)

  await act(() => returningA.reject(Object.assign(new Error('fictitious denial'), { status: 403 })))
  await until(() => html().includes('Could not load computers.'))
  await act(() => previousA.resolve([studio]))
  assert.doesNotMatch(html(), /Studio|Portable|fictitious denial/)
  assert.deepEqual(otherDevices(), [])

  await requestComputers('Retry')
  await until(() => otherDevices().includes('Fresh after retry'))
  assert.deepEqual(reads, [
    'team-a:account-a',
    'team-b:account-a',
    'team-a:account-a',
    'team-a:account-a',
  ])
  assert.deepEqual(writes, [])

  await act(() => root?.render(null))
  await show()
  await until(() => Boolean(computerAction('Load')))
  assert.deepEqual(otherDevices(), [])
  assert.equal(reads.length, 4)
})

test('focus never reads again, and a refused explicit refresh does not present stale devices', async () => {
  queryClient.mount()
  try {
    await verifyComputerRefresh()
  } finally {
    queryClient.unmount()
  }
})

async function verifyComputerRefresh() {
  stubs.list = async () => [portable]
  await show()
  await requestComputers()
  await until(() => otherDevices().includes('Portable'))
  stubs.list = async () => [studio]
  await act(() => focusManager.setFocused(false))
  await act(() => focusManager.setFocused(true))
  assert.deepEqual(reads, ['team-a:account-a'])
  assert.deepEqual(otherDevices(), ['Portable'])
  await requestComputers('Refresh')
  await until(() => otherDevices().includes('Studio'))
  assert.ok(!otherDevices().includes('Portable'))
  stubs.list = async () => {
    throw Object.assign(new Error('fictitious membership refusal'), { status: 403 })
  }
  await requestComputers('Refresh')
  await until(() => html().includes('Could not load computers.'))
  assert.doesNotMatch(html(), /fictitious membership refusal|Studio/)
  assert.match(html(), /Retry/)
  assert.deepEqual(writes, [])
}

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
  stubs.list = async () => [studio]
  stubs.status = async () => ({ unsupported: true })

  await show('team-a', 'account-a', false)
  await requestComputers()
  await until(
    () => otherDevices().includes('Studio') && html().includes('This computerNo compatible apps'),
  )
  assert.doesNotMatch(html(), /Calendar/)
})

test('old and unknown servers keep the local controls without asking for computers', async () => {
  stubs.version = undefined
  await show()
  await until(() => html().includes('Right now Planner can use: Calendar.'))
  assert.doesNotMatch(html(), /Could not load computers|Loading/)
  assert.equal(computerAction('Load'), undefined)
  stubs.version = 2
  await act(() => queryClient.invalidateQueries())
  await until(() => html().includes('Right now Planner can use: Calendar.'))
  assert.equal(computerAction('Load'), undefined)
  assert.deepEqual(reads, [])
  assert.deepEqual(writes, [])
})

test('a server with phones lists every device, and what each can connect, none or not verified', async () => {
  stubs.accountDevices = 1
  stubs.devices = async () => [
    { ...studio, platform: 'macos' },
    { deviceId: 'pc', label: 'PC', platform: 'windows', online: false, apps: [] },
    { deviceId: 'phone', label: 'iPhone', platform: 'ios', apps: ['calendar', 'contacts'] },
    { deviceId: 'android', platform: 'android', apps: [] },
  ]
  await show()
  await requestComputers()
  await until(() => otherDevices().length === 4 && html().includes('Right now Planner'))
  assert.deepEqual(otherDevices(), ['Studio', 'PC', 'iPhone', 'Android'])
  const [mac, pc, phone, android] = [...dom.document.querySelectorAll('li')]
    .filter((node) => node.querySelector('h3'))
    .map((node) => node.textContent ?? '')

  assert.match(mac, /Could not verify compatible apps/)
  assert.match(pc, /Offline.*No compatible apps/)
  assert.match(phone, /Can connect: Calendar and Contacts.*No app access for this Bot/)
  assert.doesNotMatch(phone, /Offline|Online/)
  assert.match(android, /No compatible apps/)
  assert.doesNotMatch(pc + android, /No app access/)
  assert.equal(computersGroup()?.querySelectorAll('li button, li select, li input').length, 0)
  assert.deepEqual(reads, ['devices:team-a:account-a'])

  stubs.devices = async () => {
    throw new Error('fictitious failure')
  }
  await requestComputers('Refresh')
  await until(() => html().includes('Could not load devices.'))
  assert.deepEqual(otherDevices(), [])
  stubs.devices = async () => []
  await requestComputers('Retry')
  await until(() => html().includes('No other devices.'))
  assert.deepEqual(writes, [])
})
