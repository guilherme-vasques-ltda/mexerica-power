// The day's notice and its switch over the real Token usage page, with made-up numbers:
// ?view=notice|setting|off, ?long, ?unit=cost|tokens, ?theme=light|dark, ?style=classic and ?lang=pt-BR|en|ur.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { ToastProvider } from '../../src/components/ui/ToastProvider'
import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { queryClient } from '../../src/lib/query/client'
import { locale } from '../../src/i18n'
import { startClockPreference } from '../../src/mexerica/clock-format/preference'
import { applyStyle, readStyle } from '../../src/mexerica/theme/style'
import { UsageSpikeHost } from '../../src/mexerica/usage-spike/UsageSpikeHost'
import { TokenUsage } from '../../src/views/settings/TokenUsage'

import type { UsageSpike } from '../../shared/mexerica/usage-spike'
import type { TeamUsageAnswer, TeamUsageQuery, TeamUsageRow } from '../../src/types/usage'

const params = new URLSearchParams(location.search)
const view = params.get('view') ?? 'notice'
const cost = params.get('unit') !== 'tokens'
const DAY = 86_400_000
const TITLE = params.has('long')
  ? 'Revisar o catálogo de verão e preparar as fotos dos produtos novos para a loja'
  : 'Revisar o catálogo de verão'

const row = (millions: number, keys: TeamUsageRow['keys']): TeamUsageRow => ({
  keys,
  inputTokens: millions * 960_000,
  cachedInputTokens: millions * 700_000,
  cacheWriteTokens: 0,
  outputTokens: millions * 40_000,
  reasoningTokens: 0,
  totalTokens: millions * 1_000_000,
  ...(cost ? { costUsd: millions * 1.25 } : {}),
})

/** A quiet month with one day far above it: today. */
function usage(query: TeamUsageQuery): TeamUsageAnswer {
  const model = 'claude-sonnet-5'
  const from = Date.parse(query.from)
  const days = Math.max(1, Math.round((Date.parse(query.to) - from) / DAY))

  if (query.bucket !== 'day') return { rows: [row(62, { model })], names: {} }

  return {
    rows: Array.from({ length: days }, (_, index) =>
      row(index === days - 1 ? 14.8 : 3 + (index % 4), {
        time: new Date(from + index * DAY).toISOString(),
        model,
      }),
    ),
    names: {},
  }
}

const spike: UsageSpike = {
  enabled: view !== 'off',
  notice:
    view === 'off'
      ? null
      : {
          unit: cost ? 'cost' : 'tokens',
          multiple: 3.7,
          average: cost ? 5 : 4_000_000,
          today: cost ? 18.5 : 14_800_000,
          day: new Date().toISOString().slice(0, 10),
          shown: view !== 'notice',
          conversation: { sessionId: 'demo', title: TITLE },
        },
}

Object.assign(window, {
  api: {
    appSetNativeTheme: () => Promise.resolve(),
    clock: {
      get: () => Promise.resolve({ format: 'system', system: 'h23' }),
      subscribe: () => () => undefined,
    },
    atlasQueryTeamUsage: (_team: string, query: TeamUsageQuery) => Promise.resolve(usage(query)),
    mexericaReadUsageSpike: () => Promise.resolve(spike),
    mexericaSaveUsageSpike: (_team: string, enabled: boolean) => {
      spike.enabled = enabled

      return Promise.resolve(enabled)
    },
    mexericaClaimUsageSpike: () => Promise.resolve(true),
  },
})
// The notice goes to the system when the window has no focus; the preview always shows it here.
document.hasFocus = () => true
applyStyle(readStyle())
startClockPreference(locale)

const user = { id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }

createRoot(document.getElementById('root')!).render(
  <ThemeProvider isolated>
    <QueryClientProvider client={queryClient}>
      <CurrentUserContext.Provider value={user}>
        <ToastProvider>
          <main className="min-h-screen bg-surface-sheet px-6 pb-12 pt-2">
            <div className="mx-auto w-full max-w-[760px]">
              <TokenUsage teamId="team-demo" instances={[]} />
            </div>
          </main>
          <UsageSpikeHost teamId="team-demo" onOpenConversation={() => undefined} />
        </ToastProvider>
      </CurrentUserContext.Provider>
    </QueryClientProvider>
  </ThemeProvider>,
)
