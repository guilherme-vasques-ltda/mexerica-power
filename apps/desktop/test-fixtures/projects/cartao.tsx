// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The card of a request Berga split, with made-up parts: /cartao.html, ?dark, ?lang=<locale>.
import { createRoot } from 'react-dom/client'

import type { BergaStep } from '../../src/mexerica/berga/step-types'

const params = new URLSearchParams(location.search)
const theme = params.has('dark') ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
document.documentElement.classList.add(theme)
Object.assign(window, { api: { appSetNativeTheme: () => Promise.resolve() } })

const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { publishRuntimeStates } = await import('../../src/lib/agentRuntimeStates')
const { useRequestStops } = await import('../../src/mexerica/berga/useRequestStops')
const { DelegationCard } = await import('../../src/mexerica/delegation-card/DelegationCard')

await import('../../src/index.css')

const names: Record<string, string> = { beto: 'Beto', lia: 'Lia', nina: 'Nina', teo: 'Téo' }
const step = (title: string, botId: string, status: string, more: Partial<BergaStep> = {}) => ({
  title,
  botId,
  status,
  ...(status !== 'pending' && { sessionId: title }),
  ...more,
})
const compare = step('Comparar três empresas de mudança', 'beto', 'done')
const cost = step('Calcular o custo total', 'lia', 'running')
const notice = step('Escrever o aviso do novo endereço', 'nina', 'running')
const plan = step('Desenhar a planta das mesas', 'teo', 'running')
const list = step('Montar a lista do dia', 'beto', 'pending')
const requests: Record<string, BergaStep[]> = {
  andando: [compare, cost, notice, plan, list],
  aguarda: [compare, cost, notice, { ...plan, status: 'attention' }, list],
  falhou: [
    compare,
    { ...cost, status: 'failed', reasonCode: 'stalled_after_retry' },
    notice,
    { ...plan, usageHeld: true },
    { ...list, status: 'skipped' },
  ],
  pronto: [compare, cost, notice, plan, list].map((one) => ({ ...one, status: 'done' })),
  uma: [cost],
}
const none = () => undefined

publishRuntimeStates([
  [plan.title, { state: 'active', changedAt: new Date(Date.now() - 12 * 60_000).toISOString() }],
])

const OPEN = new Set(['running', 'pending', 'attention'])

export function Card({ id, steps }: { id: string; steps: BergaStep[] }) {
  const going = steps.some(({ status }) => OPEN.has(status))
  const request = {
    id,
    title: 'Organizar a mudança do escritório',
    status: 'running',
    createdAt: '2026-12-31T12:00:00.000Z',
    originSessionId: 'berga',
    canStop: going,
    steps: steps.map((one, index) => ({
      ...one,
      index,
      ...(OPEN.has(one.status) && { canStop: true as const }),
      ...(one.status === 'pending' && { blockedBy: [1] }),
    })),
  }

  return (
    <DelegationCard
      request={request}
      botName={(botId) => names[botId]}
      onOpenWork={none}
      onOpenTower={none}
      stops={useRequestStops(request, 'team', () => Promise.resolve())}
    />
  )
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider isolated>
    <main className="flex min-h-screen flex-col gap-4 bg-appBg p-4 text-main">
      {Object.entries(requests).map(([id, steps]) => (
        <div key={id} id={id} className="w-full max-w-[640px]">
          <Card id={id} steps={steps} />
        </div>
      ))}
    </main>
  </ThemeProvider>,
)
