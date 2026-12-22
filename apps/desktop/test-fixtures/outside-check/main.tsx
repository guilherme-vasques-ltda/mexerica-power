// The hidden order check with made-up data, for screenshots: vite --config vite.outside-check-preview.config.mjs
// ?theme=dark, ?lang=en, ?style=classic, ?screen=settings|chat, ?state=empty|google|on|refused|limit (both keys, off, by default).
import '@fontsource-variable/nunito'

import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type { OutsideCheckOp } from '../../src/mexerica/outside-check/window-api'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const shown = params.get('state')

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

type Key = { provider: string; last4: string; status: string; checkedAt: string; problem?: string }

const key = (provider: string, last4: string): Key => ({
  provider,
  last4,
  status: 'ok',
  checkedAt: '2026-12-21T00:00:00Z',
  ...(provider === 'google' && (shown === 'refused' || shown === 'limit')
    ? { problem: shown }
    : {}),
})
let state = {
  enabled: shown === 'on' || shown === 'refused' || shown === 'limit',
  keys:
    shown === 'empty'
      ? []
      : [key('google', 'k9q2'), ...(shown === 'google' ? [] : [key('openai', 'f1x7')])],
}

function outsideCheck(op: OutsideCheckOp) {
  if (op.kind === 'offer') return { outsideCheck: { readsPerDay: 2000 } }
  if (op.kind === 'enabled') state = { ...state, enabled: op.enabled }
  if (op.kind === 'removeKey' || op.kind === 'saveKey') {
    const others = state.keys.filter(({ provider }) => provider !== op.provider)

    state =
      op.kind === 'saveKey'
        ? { ...state, keys: [...others, key(op.provider, op.key.slice(-4))] }
        : { enabled: state.enabled && op.provider !== 'google', keys: others }
  }

  return state
}

const known: Record<string, (...args: never[]) => unknown> = {
  apiUrlSync: () => 'https://conferencia.exemplo.test',
  mexericaOutsideCheck: async (op: OutsideCheckOp) => outsideCheck(op),
}

Object.assign(window, {
  api: new Proxy(known, {
    get: (target, name: string) => target[name] ?? (() => Promise.resolve(null)),
  }),
})
await import('../../src/index.css')
if (params.get('style') === 'classic') {
  await import('../../src/mexerica/theme/classic.css')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
}
const { queryClient } = await import('../../src/lib/query/client')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { OutsideCheckSection } = await import('../../src/mexerica/outside-check/OutsideCheckSection')
const { OutsideSignalsNotice } =
  await import('../../src/mexerica/outside-signals/OutsideSignalsNotice')
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <div className="flex min-h-screen bg-appBg text-main">
        <main className="m-2 min-w-0 flex-1 rounded-2xl border border-main bg-main">
          <div className="mx-auto max-w-[640px] px-8 py-10">
            {params.get('screen') === 'chat' ? (
              <OutsideSignalsNotice
                parts={[
                  {
                    type: 'tool-WebFetch',
                    toolCallId: 'call-1',
                    toolName: 'WebFetch',
                    state: 'output-available',
                    outsideSignals: ['model_check'],
                  } as never,
                ]}
              />
            ) : (
              <OutsideCheckSection userId="u1" />
            )}
          </div>
        </main>
      </div>
    </ToastProvider>
  </QueryClientProvider>,
)
