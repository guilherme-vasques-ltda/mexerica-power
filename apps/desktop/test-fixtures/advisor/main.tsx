import { Bot, MessageSquare, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import '../../src/index.css'

import type { PreviewStatus } from '../../src/mexerica/advisor/preview-copy'

localStorage.setItem('nuphos.locale', 'pt-BR')
const { SummaryRow, SummarySection } =
  await import('../../src/components/agent/summary/ChatSummaryRows')
const { AppSelect } = await import('../../src/components/ui/select')
const { AdvisorChatNotice, AdvisorSetting, AdvisorUsage } =
  await import('../../src/mexerica/advisor/AdvisorPreview')

const sample = new URLSearchParams(location.search)
const GUIDANCE_CAP = 8
const offer = sample.has('sem-capacidade')
  ? undefined
  : { mode: 'simulation' as const, seconds: 8, maximumCost: GUIDANCE_CAP }
const cases: Record<
  'repeated' | 'risk' | 'noPrice' | 'unsafe' | 'uncertain',
  { label: string; status: PreviewStatus; execution: number }
> = {
  repeated: {
    label: 'Erro repetido',
    status: { kind: 'repeated', cost: GUIDANCE_CAP },
    execution: 9,
  },
  risk: { label: 'Ação de risco', status: { kind: 'risk', cost: GUIDANCE_CAP }, execution: 6 },
  noPrice: { label: 'Preço indisponível', status: { kind: 'noPrice' }, execution: 6 },
  unsafe: { label: 'Sem pausa segura', status: { kind: 'unsafe' }, execution: 6 },
  uncertain: {
    label: 'Reserva pendente',
    status: { kind: 'uncertain', reserved: GUIDANCE_CAP },
    execution: 6,
  },
}

export function Preview() {
  const [enabled, setEnabled] = useState(false)
  const [scenario, setScenario] = useState<keyof typeof cases>('repeated')
  const selected = cases[scenario]
  const status = enabled ? selected.status : undefined

  return (
    <main className="min-h-screen bg-surface text-main">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line-control px-6 py-3">
        <div className="flex items-center gap-3">
          <Bot size={20} aria-hidden />
          <h1 className="text-sm font-semibold">Bot de exemplo</h1>
          <span className="rounded-full border border-line-control px-2 py-0.5 text-xs text-secondary">
            Prévia local · dados sintéticos
          </span>
        </div>
        {offer && (
          <AppSelect
            ariaLabel="Cenário da simulação"
            value={scenario}
            size="sm"
            options={Object.entries(cases).map(([value, { label }]) => ({ value, label }))}
            onValueChange={(value) => {
              if (Object.hasOwn(cases, value)) setScenario(value as keyof typeof cases)
            }}
          />
        )}
      </header>
      <div className="mx-auto grid max-w-6xl gap-6 p-6 md:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label="Conversa de exemplo" className="space-y-5">
          <div className="flex items-center gap-2 border-b border-line-control pb-3">
            <MessageSquare size={16} aria-hidden className="text-secondary" />
            <h2 className="text-sm font-medium">Conversa</h2>
          </div>
          <div className="ml-auto max-w-md rounded-xl bg-state-hover px-4 py-3 text-sm">
            Confira a lista de números e mantenha a ordem original.
          </div>
          <p className="px-2 text-sm text-main">Vou conferir o formato e os limites da lista.</p>
          <AdvisorChatNotice offer={offer} status={status} />
          {status && 'cost' in status && (
            <p className="px-2 text-sm text-main">
              Vou revisar os valores com outro método e validar o resultado antes de concluir.
            </p>
          )}
        </section>
        <aside aria-label="Detalhes do Bot" className="space-y-3">
          <div className="flex items-center gap-2 border-b border-line-control pb-3">
            <Settings2 size={16} aria-hidden className="text-secondary" />
            <h2 className="text-sm font-medium">Detalhes do Bot</h2>
          </div>
          <SummarySection title="Modelo">
            <SummaryRow icon={<Bot size={14} aria-hidden />} label="Escolha manual preservada" />
          </SummarySection>
          <AdvisorSetting offer={offer} enabled={enabled} onChange={setEnabled} />
          <AdvisorUsage offer={offer} execution={selected.execution} status={status} />
        </aside>
      </div>
    </main>
  )
}

const root = document.querySelector('#root')

if (!root) throw new Error('Missing fixture root')
createRoot(root).render(<Preview />)
