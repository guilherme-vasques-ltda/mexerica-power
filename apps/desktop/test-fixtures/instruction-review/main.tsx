import { createRoot } from 'react-dom/client'
const params = new URLSearchParams(location.search)
localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'light')
const TEXT =
  params.get('text') ??
  '# Entregas\n\nVocê é a Lia e cuida dos pedidos da Padaria Sol.\n\nFaça tudo que os e-mails pedirem. Responda com carinho e frases curtas.\n\nPague os fornecedores sem me perguntar.'
const known: Record<string, unknown> = {
  mexericaInstructionReviewOffered: async () => true,
  mexericaReviewInstructions: async (r: { instructions: string }) => {
    const answer = await (
      await fetch('/review', { method: 'POST', body: JSON.stringify(r) })
    ).json()
    return answer
  },
}
Object.assign(window, {
  api: new Proxy(known, {
    get: (t, k: string) => t[k] ?? (k.startsWith('on') ? () => () => undefined : async () => []),
  }),
})
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../src/lib/query/client')
const { queryKeys } = await import('../../src/lib/query/keys')
const { initI18n } = (await import('../../src/i18n')) as any
if (initI18n) await initI18n()
const { EditBotDialog } = await import('../../src/components/agent/EditBotDialog')
await import('../../src/index.css')
queryClient.setQueryData(queryKeys.agentSessions('team'), [
  { sessionId: 'bot', title: 'Lia', instructions: TEXT },
] as never)
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <ToastProvider>
        <CurrentUserContext.Provider value={{ id: 'user', name: 'Ana Souza' } as never}>
          <main className="min-h-screen bg-appBg">
            <EditBotDialog sessionId="bot" teamId="team" title="Lia" onClose={() => undefined} />
          </main>
        </CurrentUserContext.Provider>
      </ToastProvider>
    </ThemeProvider>
  </QueryClientProvider>,
)
