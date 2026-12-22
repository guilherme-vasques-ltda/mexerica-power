// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of ⌘K in pt-BR with made-up conversations: ?theme=light|dark and ?berga=no-computer|slow.
// Type "férias" for results, "xyz" for none.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { SessionSearchDialog } from '../../src/components/session-search/SessionSearchDialog'
import { ToastProvider } from '../../src/components/ui/ToastProvider'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { queryClient } from '../../src/lib/query/client'

const berga = new URLSearchParams(location.search).get('berga')
const at = '2026-12-21T12:00:00Z'
const conversation = (sessionId: string, title: string, firstMessage: string) => ({
  sessionId,
  title,
  firstMessage,
  messageCount: 4,
  createdAt: at,
  lastActiveAt: at,
  teamId: 'demo',
  userId: 'demo',
})
const conversations = [
  conversation('ferias', 'Escala de férias de janeiro', 'Monte a escala de férias do time'),
  conversation('politica', 'Política de férias', 'Resuma a política de férias em uma página'),
]

async function askBerga(op: { kind: string }) {
  if (op.kind === 'capabilities') return { ok: true, value: { berga: 1 } }
  if (berga === 'no-computer') return { ok: false, status: 409, message: 'no computer' }
  if (berga === 'slow') await new Promise((resolve) => setTimeout(resolve, 600_000))

  return { ok: true, value: { sessionId: 'berga' } }
}

const known: Record<string, unknown> = {
  mexericaBerga: (_team: string, op: { kind: string }) => askBerga(op),
  mexericaSearchMessages: () => Promise.resolve({ ok: false, status: 404, message: 'Not Found' }),
  agentListConversations: (_team: string, options?: { search?: string }) =>
    Promise.resolve({
      conversations: options?.search?.startsWith('f') ? conversations : [],
      hasMore: false,
      nextCursor: null,
    }),
}

Object.assign(window, {
  api: new Proxy(known, {
    get: (target, name: string) =>
      target[name] ?? (name.startsWith('on') ? () => () => undefined : () => Promise.resolve([])),
  }),
})

const noop = () => undefined

export function Preview() {
  return (
    <ThemeProvider isolated>
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext.Provider
          value={{ id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }}
        >
          <ToastProvider>
            <div className="min-h-screen bg-appBg text-main" />
            <SessionSearchDialog
              teamId="demo"
              teamName="Loja da Ana"
              userId="demo"
              open
              onClose={noop}
              onExited={noop}
              onOpen={noop}
              onCommand={noop}
              onAskBerga={noop}
              onConnectComputer={noop}
            />
          </ToastProvider>
        </CurrentUserContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

const root = document.getElementById('root')

if (root) createRoot(root).render(<Preview />)
