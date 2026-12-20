// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The window picker and its switch, with fictitious windows:
// ?theme=light|dark and ?state=ready|permission|empty.
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const state = params.get('state') ?? 'ready'

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'dark')

function thumbnail(title: string, accent: string, error: boolean): string {
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d')!

  canvas.width = 320
  canvas.height = 180
  g.fillStyle = '#f4f4f5'
  g.fillRect(0, 0, 320, 180)
  g.fillStyle = accent
  g.fillRect(0, 0, 320, 22)
  g.fillStyle = '#ffffff'
  g.font = '11px sans-serif'
  g.fillText(title, 10, 15)
  g.fillStyle = '#d4d4d8'
  for (let row = 0; row < 5; row++) g.fillRect(16, 40 + row * 18, 200 - row * 22, 8)
  if (error) {
    g.fillStyle = '#fee2e2'
    g.fillRect(16, 136, 288, 28)
    g.fillStyle = '#b91c1c'
    g.fillText('Erro 500: falha ao salvar o pedido', 26, 154)
  }

  return canvas.toDataURL()
}

const sources = [
  ['localhost:5173 · Loja Fictícia', '#2563eb', true],
  ['Terminal · npm run dev', '#18181b', false],
  ['Figma · Tela de pagamento (rascunho)', '#7c3aed', false],
  ['Painel do banco de dados · pedidos', '#0f766e', false],
  ['Planilha de testes.xlsx', '#15803d', false],
].map(([name, accent, error], index) => ({
  id: `window:${index + 1}:0`,
  name: name as string,
  thumbnail: thumbnail(name as string, accent as string, error as boolean),
  appIcon: null,
}))

Object.assign(window, {
  api: {
    appGetAppIcon: () => Promise.resolve('padrao'),
    appSetAppIcon: () => Promise.resolve(),
    appSetNativeTheme: () => Promise.resolve(),
    windowCaptureGetState: () => Promise.resolve({ enabled: true }),
    windowCaptureSetEnabled: (enabled: boolean) => Promise.resolve({ enabled }),
    windowCaptureList: () => {
      if (state === 'permission') return Promise.resolve({ ok: false, reason: 'permission' })
      if (state === 'empty') return Promise.resolve({ ok: true, sources: [] })

      return Promise.resolve({ ok: true, sources })
    },
    windowCaptureCapture: () => new Promise(() => undefined),
    windowCaptureRequestPermission: () => Promise.resolve({ ok: true }),
  },
})

const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { AppearanceSection } = await import('../../src/views/settings/personalSections')
const { WindowCapturePicker } =
  await import('../../src/mexerica/window-capture/WindowCapturePicker')
const { WindowCapturePreference } =
  await import('../../src/mexerica/window-capture/WindowCapturePreference')

await import('../../src/index.css')

const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <main className="min-h-screen bg-appBg p-8 text-primary">
        <div className="mx-auto max-w-[640px] rounded-xl bg-surface-sheet p-8">
          <AppearanceSection />
          <WindowCapturePreference />
        </div>
      </main>
      <WindowCapturePicker open={params.get('picker') !== 'off'} onClose={() => undefined} />
    </ThemeProvider>,
  )
