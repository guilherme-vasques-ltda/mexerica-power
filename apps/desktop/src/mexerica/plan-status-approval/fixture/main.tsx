import { QueryClientProvider } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { StatusAnswer, StatusRule } from '../contract'

localStorage.setItem('nuphos.locale', 'pt-BR')

const params = new URLSearchParams(location.search)
const dark = !params.has('claro')

localStorage.setItem('nuphos.theme', dark ? 'dark' : 'light')
document.documentElement.classList.toggle('light', !dark)

const legacy = params.has('avulso')
const localApi = {
  agentDecideToolApproval: () => Promise.resolve({ ok: true }),
}

Object.defineProperty(window, 'api', { value: localApi })
await import('../../../index.css')
const { BotChatToolApproval } = await import('../../../components/channels/BotChatToolApproval')
const { BotToolsSection } = await import('../../bot-tools/BotToolsSection')
const { Button } = await import('../../../components/ui/button')
const { ToastProvider } = await import('../../../components/ui/ToastProvider')
const { queryClient } = await import('../../../lib/query/client')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')

const planRef = '00000027'
const botName = 'Bot Exemplo'
const botId = 'bot-exemplo'
const week = 7 * 86_400_000

export function Preview() {
  const [card, setCard] = useState(() => ({ id: 'initial', at: Date.now() }))
  const [answer, setAnswer] = useState<StatusAnswer | 'reused' | null>(null)
  const [rules, setRules] = useState<StatusRule[]>([])
  const failDecision = useRef(params.has('recusar-decisao'))
  const failRevoke = useRef(params.has('recusar-revogacao'))

  function decide(value: StatusAnswer) {
    if (failDecision.current) {
      failDecision.current = false

      return Promise.resolve(false)
    }
    if (value === 'sevenDays') setRules([{ id: 'rule-27', planRef, expiresAt: Date.now() + week }])
    setAnswer(value)

    return Promise.resolve(true)
  }

  function askAgain() {
    if (rules.length) {
      setAnswer('reused')

      return
    }
    setAnswer(null)
    setCard({ id: crypto.randomUUID(), at: Date.now() })
  }
  const planStatus = legacy
    ? undefined
    : {
        decide,
        offer: {
          capability: 'plan-status-approval-v1',
          planRef,
          botName,
          waitUntil: card.at + 120_000,
          sevenDaysUntil: card.at + week,
        },
      }

  return (
    <main className="min-h-screen bg-surface-base px-6 py-12 text-main">
      <div className="mx-auto max-w-[980px]">
        <header className="mb-7">
          <p className="mb-1 text-xs font-medium uppercase tracking-widest text-secondary">
            Chat privado
          </p>
          <h1 className="text-2xl font-semibold">{botName}</h1>
        </header>
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(280px,1fr)]">
          <section className="space-y-5 rounded-xl border border-line-control bg-surface-sheet p-5">
            <p className="ml-auto w-fit max-w-full rounded-lg bg-state-selected px-3 py-2 text-sm">
              Como está o plano {planRef}?
            </p>
            {answer ? (
              <p role="status" className="text-sm">
                {answer === 'deny'
                  ? 'A leitura não foi realizada.'
                  : 'O plano está em andamento, com uma etapa em execução.'}
              </p>
            ) : (
              <BotChatToolApproval
                key={card.id}
                teamId="equipe-exemplo"
                botId={botId}
                approval={{
                  waitId: `wait-${card.id}`,
                  toolCallId: `tool-${card.id}`,
                  title: 'Ver o andamento do plano',
                  description: '',
                  at: card.at,
                }}
                planStatus={planStatus}
              />
            )}
            {!legacy && answer && (
              <Button variant="secondary" size="sm" onClick={askAgain}>
                Consultar novamente
              </Button>
            )}
          </section>
          {!legacy && (
            <aside className="rounded-xl border border-line-control bg-surface-sheet p-5">
              <BotToolsSection
                teamId="equipe-exemplo"
                bot={botId}
                owned
                planStatus={{
                  rules,
                  revoke: (id: string) => {
                    if (failRevoke.current) {
                      failRevoke.current = false

                      return Promise.resolve(false)
                    }
                    setRules((current) => current.filter((rule) => rule.id !== id))

                    return Promise.resolve(true)
                  },
                }}
              />
            </aside>
          )}
        </div>
      </div>
    </main>
  )
}

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview root')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={null}>
      <ToastProvider>
        <Preview />
      </ToastProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
