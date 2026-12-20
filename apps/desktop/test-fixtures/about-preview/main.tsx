import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'light')
if (params.get('style') === 'classic') localStorage.setItem('mexerica.style', 'classic')
else localStorage.removeItem('mexerica.style')

const version = params.get('version')

Object.assign(window, {
  api: {
    appGetVersion: () =>
      version === 'none' ? Promise.reject(new Error('x')) : Promise.resolve(version ?? '0.176.0'),
    changelogGetState: () =>
      Promise.resolve({
        kind: 'ready',
        entries: [
          {
            slug: 'v0-176-0',
            title: 'Mexerica 0.176.0',
            summary: '',
            date: '2026-12-20T12:00:00Z',
            url: 'https://www.mexerica.app/pt/changelog/#v0-176-0',
          },
        ],
      }),
    onChangelogStatus: () => () => undefined,
    onUpdaterStatus: () => () => undefined,
    updaterGetState: () => Promise.resolve({ kind: 'up-to-date' }),
    appOpenExternal: () => Promise.resolve(),
    appSetNativeTheme: () => Promise.resolve(),
  },
})

const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { applyStyle, readStyle } = await import('../../src/mexerica/theme/style')
const { MexericaSettingsSection } = await import('../../src/mexerica/settings/sections')
const { HELP_SECTION } = await import('../../src/mexerica/settings/catalog')
const { SidebarHelpMenu } = await import('../../src/components/sidebar/help-menu')
const { ToastProvider: Provider } = await import('../../src/components/ui/ToastProvider')

await import('../../src/index.css')
applyStyle(readStyle())

const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <Provider>
        <main className="flex min-h-screen gap-6 bg-appBg p-8 text-primary">
          <div className="flex w-[240px] flex-col justify-end rounded-xl bg-surface-sheet p-3">
            <SidebarHelpMenu onOpenShortcutsHelp={() => undefined} />
          </div>
          <div className="w-[640px] rounded-xl bg-surface-sheet p-8">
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
      </Provider>
    </ThemeProvider>,
  )
