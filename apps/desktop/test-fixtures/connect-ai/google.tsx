// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of the Google professional-use declaration with no server: /google.html,
// ?dark, ?state=missing|declared|revoked|outdated. Declaring and revoking stay in memory.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type { GoogleAccessView } from '../../shared/mexerica/google-access'

const params = new URLSearchParams(location.search)
const theme = params.has('dark') ? 'dark' : 'light'
const status = (params.get('state') ?? 'missing') as GoogleAccessView['status']

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

let state: GoogleAccessView = {
  status,
  revision: 'r1',
  termsVersion: '2026-12-20',
  billing: status === 'declared' ? 'declared-active' : 'unknown',
  privateAllowed: status === 'declared',
  ...(status === 'declared' && { declaredAt: '2026-12-20T15:00:00Z' }),
  ...(status === 'revoked' && { revokedAt: '2026-12-19T15:00:00Z' }),
}

const keep = (next: GoogleAccessView) => {
  state = next

  return Promise.resolve(state)
}

Object.assign(window, {
  api: {
    googleAccessRead: () => Promise.resolve(state),
    googleAccessDeclare: (_team: string, _id: string, answers: { billingActive?: boolean }) =>
      keep({
        ...state,
        status: 'declared',
        revision: 'r2',
        declaredAt: new Date().toISOString(),
        billing: answers.billingActive ? 'declared-active' : 'unknown',
        privateAllowed: Boolean(answers.billingActive),
      }),
    googleAccessRevoke: () =>
      keep({ ...state, status: 'revoked', revision: 'r3', revokedAt: new Date().toISOString() }),
  },
})

const { queryClient } = await import('../../src/lib/query/client')
const { GoogleAccess } = await import('../../src/mexerica/connect-ai/GoogleAccess')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <div className="flex min-h-screen bg-appBg text-main">
      <main className="m-2 flex-1 rounded-2xl border border-main bg-main p-8">
        <div className="max-w-3xl space-y-6">
          <h1 className="text-[20px] font-semibold text-main">Google Gemini</h1>
          <GoogleAccess teamId="team" connectionId="connection" disabled={false} />
        </div>
      </main>
    </div>
  </QueryClientProvider>,
)
