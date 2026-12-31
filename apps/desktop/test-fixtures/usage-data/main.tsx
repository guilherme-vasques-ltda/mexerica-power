import { createRoot } from 'react-dom/client'

// The question, the setting and the list, as if a build had somewhere to send usage data to:
// /test-fixtures/usage-data/?view=question|setting&locale=pt-BR&theme=light
const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'light')

let state = { available: true, send: false, host: 'usage.example.test' }

Object.assign(window, {
  api: {
    usageDataState: () => Promise.resolve(state),
    usageDataAsk: () => Promise.resolve(true),
    usageDataSet: (send: boolean) => {
      state = { ...state, send }

      return Promise.resolve(state)
    },
    sendDiagnostics: () => false,
    setSendDiagnostics: (send: boolean) => Promise.resolve(send),
    appSetNativeTheme: () => Promise.resolve(),
  },
})

const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { applyStyle, readStyle } = await import('../../src/mexerica/theme/style')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { UsageDataQuestion } = await import('../../src/mexerica/usage-data/UsageDataQuestion')
const { PrivacySection } = await import('../../src/views/settings/PrivacySection')

await import('../../src/index.css')
applyStyle(readStyle())

const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <ToastProvider>
        <main className="min-h-screen bg-appBg p-8 text-primary">
          {params.get('view') === 'setting' ? (
            <div className="w-[640px] rounded-xl bg-surface-sheet p-8">
              <PrivacySection />
            </div>
          ) : (
            <UsageDataQuestion active />
          )}
        </main>
      </ToastProvider>
    </ThemeProvider>,
  )
