import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type { AgentDevice } from '../../src/api'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)
// Nothing leaves this page: every desktop call stays pending, and Try again only restarts the steps.
// The fourth Box's resume is never answered, as a slow provider: its steps count from the click.
Object.assign(window, {
  api: new Proxy(
    {},
    {
      get: (_target, name) =>
        name === 'boxResume'
          ? (deviceId: string) =>
              deviceId === 'b4' ? new Promise(() => {}) : Promise.resolve({ box: {} })
          : name === 'apiUrlSync'
            ? () => 'https://exemplo.invalid'
            : () => new Promise(() => {}),
    },
  ),
})

const { queryClient } = await import('../../src/lib/query/client')
const { BoxRow } = await import('../../src/views/settings/BoxRow')
const { boxRestarts } = await import('../../src/views/settings/boxRestartStore')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const box = (deviceId: string, label: string) =>
  ({
    userId: 'owner',
    deviceId,
    label,
    platform: 'linux',
    online: false,
    access: 'manage',
    box: { provider: 'instabox', sandboxId: `sb-${deviceId}`, state: 'paused', vcpus: 4 },
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  }) as unknown as AgentDevice
const rows = [
  [box('b1', 'Box de testes'), 0],
  [box('b2', 'Box de relatórios'), 20_000],
  [box('b3', 'Box de build'), 130_000],
  [box('b4', 'Box de rotina'), undefined],
] as const

for (const [device, ago] of rows)
  if (ago !== undefined)
    boxRestarts.start(device.deviceId, 'team', 'resume', undefined, Date.now() - ago)

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ul className="min-h-screen space-y-3 bg-main p-6 text-main" style={{ width: 640 }}>
      {rows.map(([device]) => (
        <BoxRow
          key={device.deviceId}
          thisComputer={false}
          boxAvailable
          teamId="team"
          device={device}
          agents={[]}
          onSelect={() => {}}
          onChanged={() => {}}
        />
      ))}
    </ul>
  </QueryClientProvider>,
)
