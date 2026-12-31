// Settings → Action approval and the one-time notice, on a server that checks destructive
// commands: ?locale=pt-BR|en and ?theme=light|dark.
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'light')
localStorage.removeItem('nuphos.agentPermissionMode')
localStorage.removeItem('mexerica.approvalDefaultNotice')
localStorage.removeItem('mexerica.outsideCheckInvite')

Object.assign(window, {
  api: {
    mexericaCatastropheGuard: () => Promise.resolve(true),
    appSetNativeTheme: () => Promise.resolve(),
    mexericaOutsideCheck: ({ kind }: { kind: string }) =>
      Promise.resolve(
        kind === 'offer' ? { outsideCheck: { readsPerDay: 2000 } } : { enabled: false, keys: [] },
      ),
  },
})

const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ActionApprovalSection } =
  await import('../../src/mexerica/approval-default/ActionApprovalSection')
const { useApprovalDefault } =
  await import('../../src/mexerica/approval-default/useApprovalDefault')

await import('../../src/index.css')

export function Notice() {
  useApprovalDefault(() => undefined)

  return null
}

const user = { id: 'user', name: 'Ana Souza' } as never
const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <ToastProvider>
        <CurrentUserContext.Provider value={user}>
          <main className="min-h-screen bg-appBg p-8 text-primary">
            <div className="mx-auto max-w-[640px] rounded-xl bg-surface-sheet p-8">
              <ActionApprovalSection />
            </div>
          </main>
          <Notice />
        </CurrentUserContext.Provider>
      </ToastProvider>
    </ThemeProvider>,
  )
