// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of the Bot's step list, with made-up steps:
// ?view=running|checklist|ended|checklist-ended, ?theme=light|dark and ?locale=pt-BR.
import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'

import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { PlanStrip } from '../../src/mexerica/bot-plan/PlanStrip'
import { PlannedLine } from '../../src/mexerica/bot-plan/PlannedLine'

import type { PlanItem } from '../../src/mexerica/bot-plan/plan'

Object.assign(window, {
  api: {
    appGetAppIcon: () => Promise.resolve('padrao'),
    appSetAppIcon: () => Promise.resolve(),
    appSetNativeTheme: () => Promise.resolve(),
  },
})

const params = new URLSearchParams(location.search)
const view = params.get('view') ?? 'running'
const ended = view === 'ended' || view === 'checklist-ended'

const running: PlanItem[] = [
  { text: 'Ler o contrato do fornecedor', status: 'completed' },
  { text: 'Conferir os valores com a planilha', status: 'completed' },
  { text: 'Listar as cláusulas que mudaram', status: 'in_progress' },
  { text: 'Escrever o resumo para a equipe', status: 'pending' },
  { text: 'Enviar o resumo ao Rui', status: 'pending' },
]
const finished: PlanItem[] = [
  ...running.slice(0, 3).map((item) => ({ ...item, status: 'completed' as const })),
  { text: 'Escrever o resumo para a equipe', status: 'completed' },
  { text: 'Enviar o resumo ao Rui', status: 'dropped' },
]

export function OpenChecklist() {
  useEffect(() => {
    const id = window.setTimeout(() => {
      document.querySelector<HTMLButtonElement>('[data-open-me] button')?.click()
    }, 200)

    return () => {
      window.clearTimeout(id)
    }
  }, [])

  return null
}

export function Preview() {
  const open = view.startsWith('checklist')

  return (
    <div className="mx-auto flex min-h-screen max-w-xl flex-col justify-end bg-surface-main p-6 text-primary">
      {ended && (
        <div className="mb-6 space-y-2">
          <p className="text-sm text-secondary">
            Pronto: o resumo do contrato está na pasta Contratos. Deixei o envio ao Rui por sua
            conta.
          </p>
          <div data-open-me="">
            <PlannedLine items={finished} />
          </div>
        </div>
      )}
      {!ended && (
        <div data-open-me="">
          <PlanStrip items={running} />
        </div>
      )}
      <div className="rounded-2xl border border-line-control/60 bg-surface-raised p-3 text-sm text-tertiary">
        Escreva uma mensagem para o Bot…
      </div>
      {open && <OpenChecklist />}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <Preview />
  </ThemeProvider>,
)
