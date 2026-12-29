// Settings → Help, and the news over it as after an update: ?locale=pt-BR|ur|… and ?theme=light|dark.
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'light')
localStorage.removeItem('mexerica.whats-new.seen-versions')

Object.assign(window, {
  api: {
    onUpdaterStatus: () => () => undefined,
    updaterGetState: () => Promise.resolve({ kind: 'up-to-date' }),
    appOpenExternal: () => Promise.resolve(),
    appSetNativeTheme: () => Promise.resolve(),
  },
})

const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { MexericaSettingsSection } = await import('../../src/mexerica/settings/sections')
const { HELP_SECTION } = await import('../../src/mexerica/settings/catalog')
const { rememberAccounts } = await import('../../src/mexerica/whats-new/seen')
const { WhatsNewHost } = await import('../../src/mexerica/whats-new/WhatsNewHost')
const { useRestartProbe } = await import('../../src/mexerica/desktop-updates/useRestartProbe')

await import('../../src/index.css')

rememberAccounts(['user'])

export function News() {
  useRestartProbe(true)

  return <WhatsNewHost userId="user" />
}

const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <main className="min-h-screen bg-appBg p-8 text-primary">
        <div className="mx-auto max-w-[640px] rounded-xl bg-surface-sheet p-8">
          <MexericaSettingsSection
            section={HELP_SECTION}
            fallback={null}
            teamId="team"
            userId="user"
            onSelect={() => undefined}
            onOpenShortcutsHelp={() => undefined}
          />
        </div>
        <News />
      </main>
    </ThemeProvider>,
  )
