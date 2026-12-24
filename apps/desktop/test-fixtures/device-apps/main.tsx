import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type {
  DeviceAppAccess,
  DeviceAppGrant,
  DeviceStatus,
} from '../../src/mexerica/device-apps/contract'
import type { UserInfo } from '../../src/types'

const params = new URLSearchParams(location.search)
const light = params.get('theme') === 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', light ? 'light' : 'dark')
document.documentElement.classList.toggle('dark', !light)
document.documentElement.classList.toggle('light', light)
if (params.get('lang') === 'ur') document.documentElement.dir = 'rtl'
await import('../../src/index.css')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { queryClient } = await import('../../src/lib/query/client')
const { DeviceAppsPage } = await import('../../src/mexerica/device-apps/DeviceAppsPage')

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
const user: UserInfo = { id: 'demo', name: 'Demo', username: 'demo', email: 'demo@example.test' }

Object.assign(window, {
  api: {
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
  },
})

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={user}>
      <main className="min-h-screen bg-appBg p-8 text-main">
        <div className="mx-auto max-w-3xl">
          <DeviceAppsPage teamId={TEAM} />
        </div>
      </main>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
