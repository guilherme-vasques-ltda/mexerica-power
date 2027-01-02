import assert from 'node:assert/strict'

import { focusManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { UserInfo } from '../../types'
import type { AccountDevice, DeviceAppGrant, DeviceStatus, LocalDeviceApps } from './contract'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  PointerEvent: dom.PointerEvent,
  MouseEvent: dom.MouseEvent,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: (element: Element) => dom.getComputedStyle(element as never),
  requestAnimationFrame: (callback: FrameRequestCallback) => dom.requestAnimationFrame(callback),
  cancelAnimationFrame: (id: number) => dom.cancelAnimationFrame(id as never),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const row = (sessionId: string, title: string, over = {}) => ({
  sessionId,
  title,
  avatar: 'a',
  isOwner: true,
  ...over,
})

mock.module('../../components/sidebar/agentSessions', () => ({
  agentSessionsQuery: (teamId: string) => ({
    queryKey: ['test-bots', teamId],
    queryFn: () => stubs.bots(teamId),
  }),
}))
mock.module('../berga/queries', () => ({ useBergaChatId: () => {} }))
mock.module('../berga/Welcome', () => ({ BergaFace: () => null }))
mock.module('../../components/channels/channelParts', () => ({ ChatIcon: () => null }))
mock.module('./DestinationList', () => ({
  DestinationList: ({ app }: { app: string }) => <i data-destinations={app} />,
}))

const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const { DeviceAppsPage } = await import('./DeviceAppsPage')
const { DeviceAppsShortcut } = await import('./DeviceAppsShortcut')

const office: AccountDevice = {
  deviceId: 'office',
  label: 'Office Mac',
  platform: 'macos',
  online: true,
}
const travel: AccountDevice = {
  deviceId: 'travel',
  label: 'travel-mac.local',
  model: 'MacBook Air',
  platform: 'macos',
  online: false,
}
const grant = (botId: string, deviceId: string, over = {}): DeviceAppGrant => ({
  botId,
  deviceId,
  app: 'calendar',
  access: 'read',
  ...over,
})

let root: ReturnType<typeof createRoot> | undefined
let saved: DeviceAppGrant[] = []
const reads: string[] = []
const writes: { botId: string; deviceId: string; app: string; access: string }[] = []
const fixture = () => ({
  bots: async (teamId: string): Promise<object[]> => [
    row('first', 'Planner', { teamId }),
    row('second', 'Helper', { teamId }),
    row('third', 'Writer', { teamId }),
    row('shared', 'Shared', { isOwner: false, teamId }),
    row('group', 'Group', { group: true, teamId }),
    row('other', 'Wrong team', { teamId: 'foreign' }),
    row('unknown', 'Unverified owner', { isOwner: undefined, teamId }),
  ],
  capabilities: { accountDevices: 1, personalComputers: 1, deviceStatus: 1 } as object,
  apps: [
    { app: 'calendar', platforms: ['macos'], write: true },
    { app: 'contacts', platforms: ['macos'], write: false },
  ] as object[],
  devices: async (_teamId: string, _userId: string): Promise<AccountDevice[]> => [],
  thisMac: async (): Promise<LocalDeviceApps> => ({
    deviceId: 'here',
    apps: { calendar: 'authorized', contacts: 'unsupported' },
  }),
  status: async (_deviceId: string): Promise<DeviceStatus> => ({
    state: 'ready',
    apps: { calendar: 'authorized', contacts: 'authorized' },
  }),
  grants: async () => saved,
  skyberga: (): string | null => 'sky-chat',
  refuse: new Set<string>(),
})
let stubs = fixture()

Object.assign(dom, {
  api: {
    mexericaDeviceAppsPersonalComputers: (teamId: string, userId: string) => {
      reads.push(`computers:${teamId}:${userId}`)

      return stubs.devices(teamId, userId)
    },
    mexericaDeviceAppsAccountDevices: (teamId: string, userId: string) => {
      reads.push(`devices:${teamId}:${userId}`)

      return stubs.devices(teamId, userId)
    },
    mexericaDeviceAppsStatus: (_teamId: string, _userId: string, deviceId: string) => {
      reads.push(`status:${deviceId}`)

      return stubs.status(deviceId)
    },
    mexericaDeviceAppsCapabilities: async () => ({ ...stubs.capabilities, apps: stubs.apps }),
    mexericaDeviceAppsThisMac: () => stubs.thisMac(),
    mexericaDeviceAppsSkyberga: async (...asked: string[]) => {
      reads.push(`skyberga:${asked.join(':')}`)

      return stubs.skyberga()
    },
    mexericaDeviceAppsGrants: () => stubs.grants(),
    mexericaDeviceAppsSetGrant: async (input: (typeof writes)[number]) => {
      if (stubs.refuse.has(input.botId)) throw new Error('fictitious refusal')
      writes.push(input)
      saved = saved.filter(
        (g) =>
          g.botId !== input.botId ||
          g.deviceId !== input.deviceId ||
          g.app !== (input.app as never),
      )
      if (input.access !== 'none') saved.push(input as DeviceAppGrant)
    },
  },
})

const html = () => dom.document.body.textContent ?? ''
const all = (selector: string) => [
  ...(dom.document.querySelectorAll(selector) as unknown as HTMLElement[]),
]
const text = (selector: string) => all(selector).map((node) => node.textContent ?? '')
const computers = () => text('[role="radiogroup"][aria-label="Choose a computer"] [role="radio"]')
const apps = () => text('[data-testid="computer-apps"]')[0] ?? ''

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function until(check: () => boolean) {
  for (let attempt = 0; attempt < 60 && !check(); attempt++) await flush()
  assert.ok(check(), html())
}

async function press(selector: string, label: string) {
  const found = () => all(selector).find((node) => (node.textContent ?? '').startsWith(label))

  await until(() => Boolean(found()))
  await act(() => found()?.click())
}

/** Checks a Bot, or all of them, by the text of its line. */
async function check(label: string) {
  const line = all('label').find((node) => (node.textContent ?? '').startsWith(label))
  const box = line?.querySelector('input') as HTMLElement | null

  assert.ok(box, label)
  await act(() => box.click())
}

async function show(teamId = 'team-a', account = 'account-a') {
  root ??= createRoot(dom.document.body as unknown as HTMLElement)
  await act(() =>
    root?.render(
      <CurrentUserContext.Provider value={{ id: account } as UserInfo}>
        <DeviceAppsPage teamId={teamId} />
      </CurrentUserContext.Provider>,
    ),
  )
}

afterEach(async () => {
  await act(() => root?.unmount())
  root = undefined
  queryClient.clear()
  focusManager.setFocused(undefined)
  reads.length = 0
  writes.length = 0
  saved = []
  stubs = fixture()
})

test('one computer: its apps and who has access, and only the person’s own Bots to choose', async () => {
  saved = [grant('first', 'here'), grant('shared', 'here')]
  await show()
  await until(() => apps().includes('Only view: Planner'))
  assert.deepEqual(computers(), ['This MacOnline'])
  assert.doesNotMatch(apps(), /Contacts|Shared/)
  assert.equal(all('[data-destinations="calendar"]').length, 1)
  assert.deepEqual(reads, ['devices:team-a:account-a'])

  await press('button', 'Choose Agents')
  await until(() => html().includes('All my Agents (3)'))
  assert.doesNotMatch(html(), /Wrong team|Shared|Group|Unverified owner/)
  assert.deepEqual(writes, [], 'opening the choice changes nothing')
})

test('all my Bots at once: a summary by name, an explicit confirmation, then one write each', async () => {
  saved = [grant('first', 'here'), grant('second', 'here', { access: 'readWrite' })]
  await show()
  await press('button', 'Choose Agents')
  await check('All my Agents')
  await press('button', 'Review changes')
  await until(() => html().includes('More access: Writer'))
  assert.match(html(), /Less access: Helper/)
  assert.match(html(), /No change: Planner/)
  assert.deepEqual(writes, [], 'nothing is saved before the confirmation')
  await press('[role="alertdialog"] button', 'Cancel')
  assert.deepEqual(writes, [])

  await press('button', 'Review changes')
  await press('[role="alertdialog"] button', 'Apply')
  await until(() => apps().includes('Only view: Planner, Helper, and Writer'))
  assert.deepEqual(
    writes.map(({ botId, deviceId, app, access }) => [botId, deviceId, app, access]),
    [
      ['third', 'here', 'calendar', 'read'],
      ['second', 'here', 'calendar', 'read'],
    ],
  )
})

test('several Bots on another connected Mac: only that Mac and those Bots change', async () => {
  stubs.devices = async () => [office, travel]
  saved = [grant('first', 'here')]
  await show()
  await press('[role="radio"]', 'Office Mac')
  await until(() => apps().includes('Contacts'))
  assert.deepEqual(reads, ['devices:team-a:account-a', 'status:office'])
  assert.match(apps(), /Apps on Office Mac/)
  assert.doesNotMatch(apps(), /Planner/)
  assert.equal(all('[data-destinations]').length, 0)

  await press('[data-testid="device-app-calendar"] button', 'Choose Agents')
  await press('[role="radio"]', 'View and create')
  await check('Planner')
  await check('Helper')
  await press('button', 'Review changes')
  await press('[role="alertdialog"] button', 'Apply')
  await until(() => apps().includes('View and create: Planner and Helper'))
  assert.ok(writes.every((write) => write.deviceId === 'office' && write.access === 'readWrite'))
  assert.equal(writes.length, 2)
  await press('[role="radio"]', 'This Mac')
  await until(() => apps().includes('Only view: Planner'))
})

test('a Bot the server refuses is named and stays chosen; the others are saved', async () => {
  stubs.refuse.add('second')
  await show()
  await press('button', 'Choose Agents')
  await check('All my Agents')
  await press('button', 'Review changes')
  await press('[role="alertdialog"] button', 'Apply')
  await until(() => html().includes('Access did not change for Helper. Try again.'))
  assert.deepEqual(
    writes.map(({ botId }) => botId),
    ['first', 'third'],
  )
  stubs.refuse.clear()
  await press('button', 'Review changes')
  await until(() => html().includes('More access: Helper'))
  await press('[role="alertdialog"] button', 'Apply')
  await until(() => apps().includes('Only view: Planner, Helper, and Writer'))
  assert.equal(writes.length, 3)
})

test('an offline Mac shows its kind and not its address, and only lets access be removed', async () => {
  stubs.devices = async () => [office, travel]
  stubs.status = async () => ({ state: 'offline' })
  saved = [grant('first', 'travel'), grant('second', 'travel'), grant('second', 'office')]
  await show()
  await press('[role="radio"]', 'MacBook Air')
  await until(() => apps().includes('MacBook Air is offline.'))
  assert.doesNotMatch(html(), /travel-mac/)
  assert.match(html(), /shows only its model\. Rename/)
  assert.doesNotMatch(apps(), /Contacts|Choose Agents/)

  await press('button', 'Remove access')
  await until(() => html().includes('All Agents with access (2)'))
  assert.doesNotMatch(html(), /Writer|What the chosen Agents/)
  await check('Planner')
  await press('button', 'Review changes')
  await press('[role="alertdialog"] button', 'Remove access')
  await until(() => apps().includes('Only view: Helper'))
  assert.deepEqual(
    writes.map(({ botId, deviceId, access }) => [botId, deviceId, access]),
    [['first', 'travel', 'none']],
  )
})

test('offline, no support, no answer, a failed read and macOS blocking are different messages', async () => {
  const pc = { deviceId: 'pc', label: 'PC', platform: 'windows', online: true, apps: [] }

  stubs.devices = async () => [office, pc]
  stubs.status = async () => ({ state: 'ready', apps: { calendar: 'not_determined' } })
  await show()
  await press('[role="radio"]', 'Office Mac')
  await until(() => apps().includes('macOS on Office Mac does not let Mexerica use Calendar yet.'))
  assert.match(apps(), /Could not verify compatible apps/, 'Contacts had no answer')
  assert.doesNotMatch(apps(), /Allow in macOS|Open macOS settings/)

  await press('[role="radio"]', 'PC')
  await until(() => apps().includes('No compatible apps.'))
  assert.deepEqual(
    reads.filter((read) => read.startsWith('status')),
    ['status:office'],
    'a computer without apps is never asked',
  )

  await flush()
  stubs.status = async () => ({ state: 'unknown' })
  await press('[role="radio"]', 'Office Mac')
  await until(() => apps().includes('Could not verify compatible apps.'))
  assert.doesNotMatch(apps(), /No compatible apps|offline/)

  stubs.status = async () => {
    throw new Error('fictitious failure')
  }
  await press('[role="radio"]', 'PC')
  await flush()
  await press('[role="radio"]', 'Office Mac')
  await until(() => apps().includes('Could not load this computer'))
  assert.doesNotMatch(html(), /fictitious failure/)
})

test('Refresh asks the chosen Mac again, so one that dropped stops taking new access', async () => {
  stubs.devices = async () => [office]
  await show()
  await press('[role="radio"]', 'Office Mac')
  await until(() => apps().includes('Choose Agents'))
  stubs.devices = async () => [{ ...office, online: false }]
  stubs.status = async () => ({ state: 'offline' })
  await press('button', 'Refresh')
  await until(() => apps().includes('Office Mac is offline.'))
  assert.match(computers().join(' '), /Office MacOffline/)
  assert.doesNotMatch(apps(), /Choose Agents/)

  stubs.devices = async () => [office]
  stubs.status = fixture().status
  await press('button', 'Refresh')
  await until(() => apps().includes('Choose Agents'))
  assert.doesNotMatch(apps(), /offline/)

  stubs.devices = async () => {
    throw new Error('fictitious failure')
  }
  await press('button', 'Refresh')
  await until(() => html().includes('Could not load devices.'))
  assert.equal(all('[data-testid="computer-apps"]').length, 0, 'no other computer takes its place')
  stubs.devices = async () => [office]
  await press('button', 'Retry')
  await until(() => apps().includes('Apps on Office Mac') && apps().includes('Choose Agents'))
})

test('while it loads, and when several readings fail, the apps say it once', async () => {
  const slow = Promise.withResolvers<DeviceAppGrant[]>()
  const failure = async () => {
    throw new Error('fictitious failure')
  }

  stubs.grants = () => slow.promise
  await show()
  await until(() => computers().length === 1 && apps().includes('Loading…'))
  assert.equal(apps().split('Loading…').length, 2)
  await act(() => slow.resolve([]))
  await until(() => apps().includes('Choose Agents'))

  await act(() => root?.unmount())
  root = undefined
  queryClient.clear()
  stubs.devices = async () => [office]
  stubs.status = failure
  stubs.grants = failure
  await show()
  await press('[role="radio"]', 'Office Mac')
  await until(() => apps().includes('Could not load this computer'))
  assert.equal(all('[data-testid="computer-apps"] button').length, 1)
  assert.doesNotMatch(apps(), /Could not load app access|Loading/)
  Object.assign(stubs, { ...fixture(), devices: stubs.devices })
  await press('[data-testid="computer-apps"] button', 'Retry')
  await until(() => apps().includes('Choose Agents'))
})

test('a failed grant read shows no app as without access', async () => {
  stubs.grants = async () => {
    throw new Error('fictitious grant error')
  }
  await show()
  await until(() => apps().includes('Could not load app access.'))
  assert.doesNotMatch(html(), /No Agent has access|Choose Agents|fictitious grant error/)
})

test('another team or account never shows the devices of the one before', async () => {
  const slow = Promise.withResolvers<AccountDevice[]>()

  stubs.devices = async (teamId, userId) => {
    if (teamId === 'team-a') return slow.promise
    if (userId === 'account-a') return [office]

    return [{ ...office, deviceId: 'b', label: 'Account B' }]
  }
  await show()
  await until(() => reads.length === 1)
  await show('team-b')
  await until(() => computers().length === 2)
  await act(() => slow.resolve([{ ...office, label: 'Late' }]))
  await flush()
  assert.doesNotMatch(html(), /Late/)
  await show('team-b', 'account-b')
  await until(() => html().includes('Account B'))
  assert.doesNotMatch(html(), /Office Mac/)
})

test('coming back to the window never reads again, and a failed refresh hides the old list', async () => {
  queryClient.mount()
  try {
    stubs.devices = async () => [office]
    await show()
    await until(() => computers().length === 2)
    await act(() => focusManager.setFocused(false))
    await act(() => focusManager.setFocused(true))
    await flush()
    assert.deepEqual(reads, ['devices:team-a:account-a'])
    stubs.devices = async () => {
      throw new Error('fictitious membership refusal')
    }
    await press('button', 'Refresh')
    await until(() => html().includes('Could not load devices.'))
    assert.equal(computers().length, 1)
    assert.doesNotMatch(html(), /fictitious membership refusal/)
  } finally {
    queryClient.unmount()
  }
})

test('an older server: this Mac works, another one only lets saved access be removed', async () => {
  stubs.capabilities = { personalComputers: 1 }
  stubs.devices = async () => [{ deviceId: 'office', label: 'Office Mac', online: true }]
  saved = [grant('first', 'office')]
  await show()
  await until(() => apps().includes('Choose Agents'))
  await press('[role="radio"]', 'Office Mac')
  await until(() => apps().includes('Remove access'))
  assert.match(apps(), /Could not verify compatible apps/)
  assert.doesNotMatch(apps(), /Choose Agents/)
  assert.deepEqual(reads, ['computers:team-a:account-a'], 'the route it lacks is never called')
})

test('Windows or Linux opens on the first Mac; phones are only to see', async () => {
  stubs.thisMac = async () => ({ unsupported: true })
  stubs.devices = async () => [
    office,
    { deviceId: 'phone', label: 'iPhone', platform: 'ios', apps: ['calendar', 'contacts'] },
    { deviceId: 'android', platform: 'android', apps: [] },
  ]
  await show()
  await until(() => apps().includes('Apps on Office Mac') && apps().includes('Choose Agents'))
  assert.deepEqual(computers(), ['This computerOnline · No compatible apps.', 'Office MacOnline'])
  assert.match(html(), /iPhoneCan connect: Calendar and Contacts/)
  assert.match(html(), /AndroidNo compatible apps/)
})

test('without a Bot there is nothing to choose, and a server without it says so', async () => {
  stubs.bots = async () => []
  await show()
  await until(() => apps().includes('Create an Agent first to choose its app access.'))
  assert.doesNotMatch(apps(), /Choose Agents/)
  stubs.apps = []
  await act(() => queryClient.invalidateQueries())
  await until(() => html().includes('Device apps are not available on this server.'))
})

test('the list of connectors only leads to this screen, and not on a server without it', async () => {
  const opened: unknown[] = []
  const listener = (event: unknown) => opened.push((event as CustomEvent).detail)
  const render = () =>
    act(() =>
      root?.render(
        <CurrentUserContext.Provider value={{ id: 'account-a' } as UserInfo}>
          <DeviceAppsShortcut onOpen={() => opened.push('closed')} />
        </CurrentUserContext.Provider>,
      ),
    )

  dom.addEventListener('mexerica:open-settings', listener)
  try {
    root = createRoot(dom.document.body as unknown as HTMLElement)
    await render()
    await press('button', 'Device apps')
    assert.deepEqual(opened, ['closed', 'device.deviceApps'])
    stubs.apps = []
    await act(() => queryClient.invalidateQueries())
    await until(() => all('button').length === 0)
  } finally {
    dom.removeEventListener('mexerica:open-settings', listener)
  }
})

test('Skyberga has a line of its own on this Mac, for Reminders, Calendar and Notes only', async () => {
  stubs.capabilities = { ...stubs.capabilities, skybergaChat: 1 }
  stubs.apps = ['reminders', 'contacts'].map((app) => ({
    app,
    platforms: ['macos'],
    write: app === 'reminders',
  }))
  stubs.thisMac = async () => ({
    deviceId: 'here',
    apps: { reminders: 'authorized', contacts: 'authorized' },
  })
  stubs.devices = async () => [office]
  saved = [grant('sky-chat', 'here', { app: 'reminders', access: 'readWrite' })]
  await show()
  await until(() => apps().includes('View and create: Skyberga'))
  assert.ok(reads.includes('skyberga:team-a:account-a:here'))

  await press('[data-testid="device-app-contacts"] button', 'Choose Agents')
  await until(() => html().includes('All my Agents (3)'))
  assert.equal(all('label').filter((line) => line.textContent?.startsWith('Skyberga')).length, 0)
  await press('button', 'Cancel')

  await press('[data-testid="device-app-reminders"] button', 'Choose Agents')
  await until(() => html().includes('Only in its own chat, on this Mac'))
  await press('[role="radio"]', 'No access')
  await check('Skyberga')
  await press('button', 'Review changes')
  await press('[role="alertdialog"] button', 'Remove access')
  await until(() => writes.length === 1)
  assert.deepEqual(writes, [
    { botId: 'sky-chat', deviceId: 'here', app: 'reminders', access: 'none' },
  ])

  await press('[role="radio"]', 'Office Mac')
  await until(() => apps().includes('Apps on Office Mac'))
  assert.equal(reads.filter((read) => read.startsWith('skyberga')).length, 1)
})

test('no line for Skyberga from a server that does not know it, or without its chat', async () => {
  await show()
  await until(() => apps().includes('Calendar'))
  assert.ok(!reads.some((read) => read.startsWith('skyberga')))
  await act(() => root?.unmount())
  root = undefined
  queryClient.clear()
  stubs.capabilities = { ...stubs.capabilities, skybergaChat: 1 }
  stubs.skyberga = () => null
  await show()
  await press('button', 'Choose Agents')
  await until(() => html().includes('All my Agents (3)'))
  assert.doesNotMatch(html(), /Skyberga/)
})
