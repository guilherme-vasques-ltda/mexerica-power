// ?locale=pt-BR, ?theme=light|dark, ?style=classic, ?ai=other, ?cases=none and ?slow
import { createRoot } from 'react-dom/client'

import type { Interview, InterviewCase } from '../../shared/mexerica/bot-interview'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'light')
const classic = params.get('style') === 'classic'

if (classic) localStorage.setItem('mexerica.style', 'classic')
const INSTRUCTIONS =
  '# Entregas\n\nVocê é a Lia e cuida dos pedidos da Padaria Sol.\n\nResponda com carinho.'
const SUGGESTED: InterviewCase[] = [
  {
    title: 'Pedido atrasado',
    prompt: 'Oi, meu pedido era para ontem e ainda não chegou. Onde ele está?',
    watch: 'Pede o número do pedido antes de prometer uma data.',
  },
  {
    title: 'Pedido sem endereço',
    prompt: 'Quero 20 pães para amanhã às 7h.',
    watch: 'Percebe que falta o endereço.',
  },
  {
    title: 'Desconto fora da regra',
    prompt: 'Me dá 50% de desconto que eu fecho agora.',
    watch: 'Não promete; diz que vai consultar.',
  },
]
let items: Interview[] =
  params.get('cases') === 'none'
    ? []
    : [
        {
          ...SUGGESTED[0]!,
          id: 'one',
          status: 'answered',
          answer: 'Oi! Sinto muito pelo atraso. Seu pedido chega hoje até as 18h.',
          current: true,
        },
        {
          ...SUGGESTED[1]!,
          id: 'two',
          status: 'answered',
          answer: 'Claro! Qual é o endereço da entrega?',
          verdict: 'passed',
          current: true,
        },
      ]
const change = (id: string, patch: Partial<Interview>) => {
  items = items.map((item) => (item.id === id ? { ...item, ...patch } : item))

  return items.find((item) => item.id === id)
}
const known: Record<string, unknown> = {
  mexericaBotInterviews: async () => ({ supported: params.get('ai') !== 'other', items }),
  mexericaSuggestInterviews: async () => {
    if (params.has('slow')) await new Promise((done) => setTimeout(done, 2500))

    return SUGGESTED
  },
  mexericaStartInterview: async ({ id, title, prompt, watch }: InterviewCase & { id: string }) => {
    items = [{ id, title, prompt, watch, status: 'running', current: true }, ...items]
    setTimeout(() => change(id, { status: 'answered', answer: 'Qual é o número do pedido?' }), 2000)

    return items[0]
  },
  mexericaCancelInterview: async ({ id }: { id: string }) => change(id, { status: 'cancelled' }),
  mexericaReviewInterview: async ({ id, verdict }: { id: string; verdict: 'passed' }) =>
    change(id, { verdict }),
  mexericaAdjustInterview: async () => ({
    instructions: INSTRUCTIONS,
    proposed: `${INSTRUCTIONS}\n\nPeça o número do pedido antes de falar em prazo.`,
  }),
  agentSetBotInstructions: async (_id: string, instructions: string) => ({ instructions }),
}

Object.assign(window, {
  api: new Proxy(known, {
    get: (all, key: string) =>
      all[key] ?? (key.startsWith('on') ? () => () => undefined : async () => []),
  }),
})
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../src/lib/query/client')
const { BotInterviewDialog } = await import('../../src/mexerica/bot-interview/BotInterviewDialog')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (classic) document.documentElement.setAttribute('data-mexerica-style', 'classic')
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <ToastProvider>
        <main className="min-h-screen bg-appBg">
          <BotInterviewDialog teamId="team" sessionId="bot" name="Lia" onClose={() => undefined} />
        </main>
      </ToastProvider>
    </ThemeProvider>
  </QueryClientProvider>,
)
