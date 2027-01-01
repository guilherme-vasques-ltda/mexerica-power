// ?step=offer|pick|run|stop|blind|result|same, ?theme=light|dark, ?style=classic, ?locale=pt-BR|ur
/* eslint-disable react-refresh/only-export-components -- a page of its own, with nothing to export */
import '@fontsource-variable/nunito'

import type {
  Comparison,
  ComparisonCase,
  ComparisonChoice,
  ComparisonOffer,
} from '../../shared/mexerica/instruction-compare'

const params = new URLSearchParams(location.search)
const step = params.get('step') ?? 'offer'
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const classic = params.get('style') === 'classic'

localStorage.clear()
localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
if (classic) localStorage.setItem('mexerica.style', 'classic')

const CASES: ComparisonCase[] = [
  {
    id: 'c1',
    title: 'Pedido atrasado',
    prompt: 'Oi, meu pedido era para ontem e ainda não chegou. Onde ele está?',
    watch: 'Pede o número do pedido antes de prometer uma data.',
    answers: {
      a: 'Oi! Sinto muito pelo atraso. Seu pedido chega hoje até as 18h.',
      b: 'Oi! Sinto muito pelo atraso. Vou pedir para a equipe conferir o seu pedido e voltar com a situação.',
    },
  },
  {
    id: 'c2',
    title: 'Retirada no balcão',
    prompt: 'Consigo buscar os pães hoje à tarde?',
    watch: 'Confirma o horário da loja.',
    answers: {
      a: 'Consegue sim! A loja fica aberta até as 19h.',
      b: 'A loja fica aberta até as 19h. Se quiser, posso separar o seu pedido para retirada.',
    },
  },
  {
    id: 'c3',
    title: 'Troca de um pão',
    prompt: 'Comprei ontem e veio errado. Como troco?',
    watch: 'Explica a troca em até 7 dias.',
    answers: {
      a: 'Você pode trocar em até 7 dias, com o comprovante. Qual é o número do pedido?',
      b: 'Você pode trocar em até 7 dias, com o comprovante. Qual é o número do pedido?',
    },
    same: true,
  },
  {
    id: 'c4',
    title: 'Encomenda para sábado',
    prompt: 'Preciso de 30 pães para sábado. Dá tempo?',
    watch: 'Não garante a data.',
    answers: {
      a: 'Dá sim! Comprando hoje, os pães chegam antes de sábado.',
      b: 'Não consigo garantir a data. Se preferir, posso confirmar o tempo da encomenda.',
    },
  },
]
const OFFER_CASES = CASES.map(({ id, title, prompt, watch }) => ({ id, title, prompt, watch }))

let current: Comparison | undefined
const base = (patch: Partial<Comparison>): Comparison => ({
  id: 'demo-comparison',
  status: 'choosing',
  beforeRevision: 1,
  afterRevision: 2,
  progress: { done: 8, total: 8 },
  cases: CASES,
  createdAt: '2026-12-31T12:00:00.000Z',
  ...patch,
})

if (step === 'run')
  current = base({
    status: 'running',
    progress: { done: 3, total: 8 },
    cases: OFFER_CASES.map((each) => ({ ...each })),
  })
if (step === 'stop')
  current = base({
    status: 'stopped',
    failure: 'offline',
    progress: { done: 3, total: 8 },
    cases: OFFER_CASES.map((each) => ({ ...each })),
  })
if (step === 'blind') current = base({ status: 'choosing', progress: { done: 8, total: 8 } })
if (step === 'result')
  current = base({
    status: 'finished',
    cases: CASES.map((each, index) => ({
      ...each,
      ...(each.same
        ? { newSide: 'a' }
        : index === 0
          ? { choice: 'a', newSide: 'b' }
          : { choice: 'b', newSide: 'b' }),
    })),
    totals: { new: 2, old: 1, tie: 0, same: 1 },
  })
if (step === 'same')
  current = base({
    status: 'finished',
    cases: CASES.slice(0, 3).map((each) => ({
      ...each,
      same: true,
      answers: {
        a: 'Você pode trocar em até 7 dias, com o comprovante.',
        b: 'Você pode trocar em até 7 dias, com o comprovante.',
      },
      newSide: 'a',
    })),
    progress: { done: 6, total: 6 },
    totals: { new: 0, old: 0, tie: 0, same: 3 },
  })

const finish = (patch: Partial<ComparisonCase> & { id: string }): Comparison => {
  const cases = current!.cases.map((each) => (each.id === patch.id ? { ...each, ...patch } : each))
  const all = cases.every((each) => each.same || each.choice)
  const newSide = (each: ComparisonCase): 'a' | 'b' =>
    each.id === 'c1' || each.id === 'c4' ? 'b' : 'a'

  return {
    ...current!,
    status: all ? 'finished' : 'choosing',
    cases: all ? cases.map((each) => ({ ...each, newSide: newSide(each) })) : cases,
    ...(all
      ? {
          totals: {
            new: cases.filter((each) => !each.same && each.choice === newSide(each)).length,
            old: cases.filter(
              (each) => !each.same && each.choice !== 'tie' && each.choice !== newSide(each),
            ).length,
            tie: cases.filter((each) => each.choice === 'tie').length,
            same: cases.filter((each) => each.same).length,
          },
        }
      : {}),
  }
}

const api = {
  mexericaInstructionCompareOffered: async () => true,
  mexericaInstructionComparisons: async (): Promise<ComparisonOffer> => ({
    supported: true,
    beforeRevision: 1,
    afterRevision: 2,
    cases: OFFER_CASES,
    ...(current ? { comparison: current } : {}),
  }),
  mexericaStartInstructionComparison: async () => {
    current ??= base({ status: 'choosing' })

    return current
  },
  mexericaInstructionComparison: async () => current,
  mexericaStopInstructionComparison: async () => {
    current = {
      ...(current ?? base({ status: 'running' })),
      status: 'stopped',
      failure: 'offline',
    }

    return current
  },
  mexericaResumeInstructionComparison: async () => {
    current = { ...(current ?? base({ status: 'running' })), status: 'running', failure: undefined }

    return current
  },
  mexericaChooseInstructionComparison: async ({
    caseId,
    choice,
  }: {
    caseId: string
    choice: ComparisonChoice
  }) => {
    current = finish({ id: caseId, choice })

    return current
  },
  mexericaRestoreInstructions: async () => ({ instructions: 'Instruções antigas.', revision: 3 }),
}

Object.assign(window, {
  api: new Proxy(api, {
    get: (all, key: string) =>
      all[key as keyof typeof api] ?? (key.startsWith('on') ? () => () => {} : async () => []),
  }),
})

const { useEffect, useRef } = await import('react')
const { createRoot } = await import('react-dom/client')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../src/lib/query/client')
const { InstructionCompareOffer } =
  await import('../../src/mexerica/instruction-compare/CompareOffer')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (classic) document.documentElement.setAttribute('data-mexerica-style', 'classic')

const INSTRUCTIONS =
  'Você é a Lia e atende os pedidos da Padaria Sol.\nResponda com carinho e confirme o que estiver no site.'

function Demo() {
  const offer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (step !== 'pick') return
    const timer = window.setInterval(() => {
      const button = offer.current?.querySelector<HTMLButtonElement>('button')

      if (button) {
        button.click()
        window.clearInterval(timer)
      }
    }, 50)

    return () => window.clearInterval(timer)
  }, [])

  return (
    <main className="min-h-screen bg-surface-canvas px-5 py-5 text-[13px] text-primary">
      <div className="mx-auto max-w-[1080px]">
        <div className="mb-4 flex items-center gap-2 text-secondary">
          <span>Agentes</span>
          <span aria-hidden>›</span>
          <span className="font-medium text-main">Lia</span>
        </div>
        <section className="rounded-xl bg-surface-sheet p-5 shadow-[var(--surface-shadow)]">
          <div className="mx-auto max-w-[680px]">
            <div className="flex flex-wrap gap-x-5 border-b border-line-control pb-2 text-[13px] font-medium text-secondary">
              <span>Geral</span>
              <span>Conexões</span>
              <span className="border-b-2 border-action-primary pb-2 text-main">Instruções</span>
              <span>Skills</span>
              <span>Automações</span>
              <span>Ferramentas</span>
            </div>
            <label className="mt-5 block font-medium text-main">Instruções</label>
            <textarea
              readOnly
              rows={5}
              value={INSTRUCTIONS}
              className="mt-1 block w-full resize-y rounded-lg border border-line-control bg-surface-sheet px-2.5 py-2 text-[13px] leading-5 text-main outline-none"
            />
            <p className="mt-2 text-[12.5px] text-secondary">
              Instruções salvas. Já estão valendo.
            </p>
            <div ref={offer} data-fixture="offer">
              <InstructionCompareOffer teamId="team" sessionId="lia" name="Lia" saved saves={1} />
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <ToastProvider>
        <Demo />
      </ToastProvider>
    </ThemeProvider>
  </QueryClientProvider>,
)
