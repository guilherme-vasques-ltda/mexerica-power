// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of the Bot's step list, with made-up steps:
// ?view=running|checklist|ended|checklist-ended, ?view=work&state=running|paused|completed|no-list|long|partial (&done=open unfolds the finished steps), ?theme=light|dark and ?locale=pt-BR.
// ?source=server reads the lists from what the server streamed and stored (server-turns.json).
import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'

import { applyEvent } from '../../src/components/agent/panel/applyEvent'
import { fromPersistedMessages } from '../../src/components/agent/panel/persistence'
import { t } from '../../src/i18n'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { PlanStrip } from '../../src/mexerica/bot-plan/PlanStrip'
import { PlannedLine } from '../../src/mexerica/bot-plan/PlannedLine'

import { endedTurnPlan, liveTurnPlan } from '../../src/mexerica/bot-plan/read'

import { WorkSection } from '../../src/mexerica/bot-plan/WorkSection'
import { workView } from '../../src/mexerica/bot-plan/workModel'

import turns from './server-turns.json'

import type { Message } from '../../src/components/agent/panel/model'
import type { AgentPersistedMessage } from '../../src/api'
import type { PlanItem } from '../../src/mexerica/bot-plan/plan'

Object.assign(window, {
  api: {
    appSetNativeTheme: () => Promise.resolve(),
  },
})

const params = new URLSearchParams(location.search)
const view = params.get('view') ?? 'running'
const ended = view === 'ended' || view === 'checklist-ended'

const server = params.get('source') === 'server'
const turn = turns.turns[1] as { frames: Record<string, unknown>[]; parts: unknown[] }
const midway = turn.frames.findIndex((frame) => frame.type === 'tool-output-available') + 1
const streamed = (upTo: number): Message[] => [
  {
    id: 'a2',
    role: 'assistant',
    parts: turn.frames.slice(0, upTo).reduce<ReturnType<typeof applyEvent>>(applyEvent, []),
  },
]
const reloaded = fromPersistedMessages([
  { id: 'a2', role: 'assistant', parts: turn.parts },
] as unknown as AgentPersistedMessage[])
const serverRunning = liveTurnPlan(streamed(midway))?.items ?? []
const serverFinished = endedTurnPlan(reloaded, 'a2')?.items ?? []

const running: readonly PlanItem[] = server
  ? serverRunning
  : [
      { text: 'Ler o contrato do fornecedor', status: 'completed' },
      { text: 'Conferir os valores com a planilha', status: 'completed' },
      { text: 'Listar as cláusulas que mudaram', status: 'in_progress' },
      { text: 'Escrever o resumo para a equipe', status: 'pending' },
      { text: 'Enviar o resumo ao Rui', status: 'pending' },
    ]
const finished: readonly PlanItem[] = server
  ? serverFinished
  : [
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
            {server
              ? 'Terminei a conferência.'
              : 'Pronto: o resumo do contrato está na pasta Contratos. Deixei o envio ao Rui por sua conta.'}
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

const WORK = {
  long: {
    running: false,
    items: Array.from({ length: 54 }, (_, i): PlanItem => ({
      text: i === 50 ? 'Conferir os valores da proposta' : `Etapa ${i + 1}`,
      status: i < 50 ? 'completed' : i === 50 ? 'in_progress' : 'pending',
    })),
    earlier: false,
  },
  partial: {
    running: false,
    items: running.slice(0, 2),
    partial: true as const,
    earlier: false,
  },
  running: { running: true, items: running, actions: 9, earlier: false },
  paused: { running: false, items: running, earlier: false },
  completed: {
    running: false,
    items: [
      { text: 'Ler o contrato do fornecedor', status: 'completed' as const },
      {
        text: 'Criar resumo.md',
        status: 'completed' as const,
        checked: { kind: 'file' as const, at: Date.now() },
      },
      {
        text: 'Rodar `conferir-planilha contrato.xlsx`',
        status: 'completed' as const,
        checked: { kind: 'command' as const, at: Date.now() },
      },
      { text: 'Avisar a equipe', status: 'completed' as const },
    ],
    earlier: false,
  },
  'no-list': { running: true, items: [], actions: 6, earlier: false },
}

/** The summary's column with its Work section, as it stands beside a conversation. */
export function WorkPreview() {
  const plan = WORK[(params.get('state') ?? 'running') as keyof typeof WORK]
  const work = workView(plan, undefined)

  return (
    <div className="flex min-h-screen justify-end bg-surface-main p-6 text-primary">
      <aside data-open-me="" className="flex w-[304px] flex-col gap-3 px-3.5 py-3">
        {work && (
          <WorkSection
            view={work}
            line={{ text: t('Running a command|tool'), command: 'conferir-planilha contrato.xlsx' }}
            onOpen={() => {}}
          />
        )}
      </aside>
      {params.get('done') === 'open' && <OpenChecklist />}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>{view === 'work' ? <WorkPreview /> : <Preview />}</ThemeProvider>,
)
