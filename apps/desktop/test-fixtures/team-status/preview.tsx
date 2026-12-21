// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of the team status line at the top of Stats, with made-up numbers:
// ?view=active|partial|quiet|old|loading|none, ?theme=light|dark and ?lang=pt-BR|en|ur.
import { createRoot } from 'react-dom/client'

import { ThemeProvider } from '../../src/hooks/ThemeProvider'
import { CurrentUserContext } from '../../src/hooks/useCurrentUser'
import { locale, t } from '../../src/i18n'
import { startClockPreference } from '../../src/mexerica/clock-format/preference'
import { TeamStatusLine } from '../../src/mexerica/home/TeamStatusLine'

const view = new URLSearchParams(location.search).get('view') ?? 'active'
const now = Date.now()
const asOf = new Date(view === 'old' ? now - 26 * 3_600_000 : now - 4 * 60_000)
const FACTS: Record<string, Record<string, number>> = {
  active: { runningNow: 2, questionsWaitingForYou: 1, tasksDone: 3, spentUsd: 2.1 },
  partial: { runningNow: 1, tasksDone: 4 },
  quiet: { runningNow: 0, questionsWaitingForYou: 0, tasksDone: 0, spentUsd: 0 },
  old: { runningNow: 0, questionsWaitingForYou: 2, tasksDone: 1, spentUsd: 0.42 },
  none: {},
}

Object.assign(window, {
  api: {
    appSetNativeTheme: () => Promise.resolve(),
    clock: {
      get: () => Promise.resolve({ format: 'system', system: 'h23' }),
      subscribe: () => () => undefined,
    },
    mexericaHome: () =>
      view === 'loading'
        ? new Promise(() => undefined)
        : Promise.resolve({
            ok: true,
            value: {
              asOf: asOf.toISOString(),
              windowStart: new Date(asOf.getTime() - 7 * 86_400_000).toISOString(),
              windowDays: 7,
              facts: FACTS[view] ?? {},
            },
          }),
  },
})

startClockPreference(locale)

const user = { id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }

createRoot(document.getElementById('root')!).render(
  <ThemeProvider isolated>
    <CurrentUserContext.Provider value={user}>
      <div className="min-h-screen bg-surface-sheet px-6 pb-12 pt-5">
        <div className="mx-auto w-full max-w-[820px] space-y-8">
          <h1 className="text-lg font-medium text-main">{t('Stats')}</h1>
          <TeamStatusLine teamId="team-demo" />
          <section
            aria-label={t('Virtual office')}
            className="flex items-center justify-between gap-4 rounded-xl border border-dashed border-line-control px-4 py-4"
          >
            <div>
              <h2 className="text-sm font-medium text-main">{t('Virtual office')}</h2>
              <p className="mt-1 text-xs text-tertiary">{t('A shared space for your Bots.')}</p>
            </div>
            <span className="shrink-0 rounded-full bg-state-selected px-2.5 py-1 text-xs text-tertiary">
              {t('Coming soon')}
            </span>
          </section>
        </div>
      </div>
    </CurrentUserContext.Provider>
  </ThemeProvider>,
)
