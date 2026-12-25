import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { deviceAppsMocks } from './mocks'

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
const user: UserInfo = { id: 'demo', name: 'Demo', username: 'demo', email: 'demo@example.test' }

Object.assign(window, { api: deviceAppsMocks(params) })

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
