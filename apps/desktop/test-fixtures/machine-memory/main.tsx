// The chat footer's RAM meter, its popover, the hold on a new chat and the setting, with
// fictitious data: ?theme=light|dark.
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'dark')
Object.assign(window, {
  api: {
    appSetNativeTheme: () => Promise.resolve(),
    mexericaSetMemoryLimit: (_d: string, _t: string, limit: unknown) => Promise.resolve(limit),
  },
})

const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { MachineRamStatus } = await import('../../src/mexerica/machine-memory/MachineRamStatus')
const { MemoryHoldNotice } = await import('../../src/mexerica/machine-memory/MemoryHold')
const { MemoryLimitCard } = await import('../../src/mexerica/machine-memory/MemoryLimitCard')
const { machineMemory } = await import('../../src/mexerica/machine-memory/presentation')
const { recordReading } = await import('../../src/mexerica/machine-memory/useMachineMemory')

await import('../../src/index.css')

const GB = 1024 ** 3
const now = Date.now()

function device(deviceId: string, label: string, usedGb: number) {
  for (let i = 59; i >= 0; i--)
    recordReading(deviceId, {
      sampledAt: new Date(now - i * 5_000).toISOString(),
      cpuPercent: 31 + 18 * Math.sin(i / 6),
      memory: { used: (usedGb - (i / 59) * 1.5 + 0.3 * Math.sin(i / 5)) * GB, total: 16 * GB },
      disk: { used: 0, total: 1 },
    })

  return {
    deviceId,
    label,
    platform: 'darwin',
    online: true,
    metricsStatus: 'live' as const,
    memoryLimit: { enabled: true, percent: 90 },
    memoryLimitAdjustable: true,
    memoryBlocked: usedGb / 16 > 0.9,
    metrics: {
      sampledAt: new Date(now).toISOString(),
      cpuPercent: 31,
      memory: { used: usedGb * GB, total: 16 * GB },
      disk: { used: 312 * GB, total: 494 * GB },
      sessions: [
        { label: 'claude-code', bytes: 3.4 * GB },
        { label: 'codex', bytes: 1.8 * GB },
        { label: 'opencode', bytes: 0.6 * GB },
      ],
    },
  }
}

const machines = [
  device('mac-a', 'MacBook de exemplo', 10.1),
  device('mac-b', 'Box de exemplo', 13.1),
  device('mac-c', 'Computador de exemplo', 14.9),
]

export function Footer({ index }: { index: number }) {
  const d = machines[index]!

  return (
    <div className="flex w-[640px] items-center gap-2 rounded-xl border border-line-control/70 bg-surface px-3 py-2 text-[12px] text-secondary">
      <span>Claude Opus · médio</span>
      <span className="text-tertiary">·</span>
      <span>🖥 {d.label}</span>
      <MachineRamStatus reload={() => {}} memory={machineMemory(d)} device={d} />
      <span className="font-mono">83% restante</span>
    </div>
  )
}

export function Preview() {
  const full = machineMemory(machines[2])!

  return (
    <ThemeProvider>
      <main className="flex min-h-screen flex-col gap-4 bg-main p-8 text-main">
        <h1 className="text-[15px] font-medium">Rodapé da caixa de chat (dados fictícios)</h1>
        <Footer index={0} />
        <Footer index={1} />
        <div className="w-[640px]">
          <MemoryHoldNotice
            memory={full}
            waiting={params.get('waiting') === '1'}
            onWait={() => {}}
            onCancel={() => {}}
            onChooseOther={() => {}}
          />
          <Footer index={2} />
        </div>
        <div className="w-[640px]">
          <MemoryLimitCard device={machines[0]} teamId="team" />
        </div>
      </main>
    </ThemeProvider>
  )
}

createRoot(document.getElementById('root')!).render(<Preview />)
