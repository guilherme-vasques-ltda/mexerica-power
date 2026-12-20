// Settings → Help with the "What's new" feed as the site publishes it: ?locale=pt-BR|en|es and ?theme=light|dark.
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'light')
localStorage.removeItem('nuphos.whats-new.last-seen-slug')

const entry = (version: string, date: string) => ({
  slug: `v${version.replaceAll('.', '-')}`,
  title: `Mexerica ${version}`,
  summary: '',
  date: `${date}T12:00:00Z`,
  coverUrl: 'https://www.mexerica.app/assets/capa-compartilhamento-mascote-1200x630.png',
  url: `https://www.mexerica.app/pt/changelog/#v${version.replaceAll('.', '-')}`,
})
const entries = [
  entry('0.176.0', '2026-12-20'),
  entry('0.175.0', '2026-12-19'),
  entry('0.174.0', '2026-12-19'),
]

Object.assign(window, {
  api: {
    changelogGetState: () => Promise.resolve({ kind: 'ready', entries }),
    onChangelogStatus: () => () => undefined,
    onUpdaterStatus: () => () => undefined,
    updaterGetState: () => Promise.resolve({ kind: 'up-to-date' }),
    appOpenExternal: () => Promise.resolve(),
    appSetNativeTheme: () => Promise.resolve(),
  },
})

const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { MexericaSettingsSection } = await import('../../src/mexerica/settings/sections')
const { HELP_SECTION } = await import('../../src/mexerica/settings/catalog')

await import('../../src/index.css')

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
      </main>
    </ThemeProvider>,
  )
