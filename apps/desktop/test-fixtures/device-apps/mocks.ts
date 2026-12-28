// Made-up computers, phones, Bots and accesses, for this preview and the Catalog's.
import type {
  DeviceAppAccess,
  DeviceAppGrant,
  DeviceStatus,
} from '../../src/mexerica/device-apps/contract'

const TEAM = 'demo'
const FACES = ['07-ada', '02-leonardo', '05-rembrandt', 'mike']
const bots = ['Agenda', 'Atendimento', 'Compras', 'Pesquisa'].map((title, index) => ({
  sessionId: `bot-${String(index)}`,
  title,
  avatar: FACES[index],
  isOwner: true,
  teamId: TEAM,
  updatedAt: new Date(0).toISOString(),
}))
let grants: DeviceAppGrant[] = [
  { botId: 'bot-0', deviceId: 'here', app: 'calendar', access: 'readWrite' },
  { botId: 'bot-2', deviceId: 'here', app: 'calendar', access: 'read' },
  { botId: 'bot-0', deviceId: 'travel', app: 'calendar', access: 'read' },
  { botId: 'bot-3', deviceId: 'travel', app: 'notes', access: 'readWrite' },
]
const states: Record<string, DeviceStatus> = {
  office: {
    state: 'ready',
    apps: {
      calendar: 'authorized',
      reminders: 'authorized',
      contacts: 'denied',
      notes: 'authorized',
    },
  },
  travel: { state: 'offline' },
}

export const deviceAppsMocks = (params: URLSearchParams) => ({
  agentListConversations: () => Promise.resolve({ conversations: bots, nextCursor: null }),
  mexericaDeviceAppsCapabilities: () =>
    Promise.resolve({
      personalComputers: 1,
      ...(params.has('old') ? {} : { accountDevices: 1, deviceStatus: 1 }),
      apps: [
        { app: 'calendar', platforms: ['macos', 'ios'], write: true },
        { app: 'reminders', platforms: ['macos', 'ios'], write: true },
        { app: 'contacts', platforms: ['macos', 'ios'], write: false },
        { app: 'notes', platforms: ['macos'], write: true },
      ],
    }),
  mexericaDeviceAppsThisMac: () =>
    Promise.resolve({
      deviceId: 'here',
      apps: {
        calendar: 'authorized',
        reminders: 'authorized',
        contacts: 'not_determined',
        notes: 'authorized',
      },
    }),
  mexericaDeviceAppsPersonalComputers: () =>
    Promise.resolve([{ deviceId: 'office', label: 'Mac do escritório', online: true }]),
  mexericaDeviceAppsAccountDevices: () =>
    Promise.resolve([
      { deviceId: 'office', label: 'Mac do escritório', platform: 'macos', online: true },
      {
        deviceId: 'travel',
        label: 'travel-mac.example.test',
        model: 'MacBook Air',
        platform: 'macos',
        online: false,
      },
      { deviceId: 'pc', label: 'PC da loja', platform: 'windows', online: true, apps: [] },
      {
        deviceId: 'phone',
        label: 'iPhone',
        platform: 'ios',
        apps: ['calendar', 'reminders', 'contacts'],
      },
    ]),
  mexericaDeviceAppsStatus: (_team: string, _user: string, deviceId: string) =>
    Promise.resolve(states[deviceId] ?? { state: 'unknown' }),
  mexericaDeviceAppsGrants: () => Promise.resolve([...grants]),
  mexericaDeviceAppsSetGrant: (
    input: Omit<DeviceAppGrant, 'access'> & { access: DeviceAppAccess },
  ) => {
    if (params.has('refuse') && input.botId === 'bot-1')
      return Promise.reject(new Error('Refused in this preview'))
    grants = grants.filter(
      (g) => g.botId !== input.botId || g.deviceId !== input.deviceId || g.app !== input.app,
    )
    if (input.access !== 'none') grants.push({ ...input, access: input.access })

    return Promise.resolve()
  },
  mexericaDeviceAppsDestinations: (app: string) =>
    Promise.resolve({
      status: 'authorized',
      items:
        app === 'calendar'
          ? [
              { id: 'home', title: 'Casa', isDefault: true, local: true, released: true },
              { id: 'work', title: 'Trabalho', isDefault: false, local: false, released: false },
            ]
          : [],
    }),
  mexericaDeviceAppsRequestAccess: () => Promise.resolve('denied'),
})
