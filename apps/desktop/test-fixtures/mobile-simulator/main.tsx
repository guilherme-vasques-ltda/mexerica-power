// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Mobile simulator panel with a fake bridge and made-up devices:
// ?state=ready|android|android-on|missing|empty and ?theme=light|dark.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const state = params.get('state') ?? 'ready'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
localStorage.removeItem('mexerica.style')
document.documentElement.classList.toggle('light', theme === 'light')

const devices =
  {
    ready: [
      {
        id: 'ios:3F2A9C1E-7B4D-4E8A-9C21-5D6E7F8A9B0C',
        platform: 'ios',
        kind: 'simulator',
        name: 'iPhone 17 Pro',
        runtime: 'iOS 27.2',
        state: 'booted',
      },
      {
        id: 'ios:8C1D2E3F-4A5B-4C6D-8E7F-9A0B1C2D3E4F',
        platform: 'ios',
        kind: 'simulator',
        name: 'iPhone Air',
        runtime: 'iOS 27.2',
        state: 'shutdown',
      },
      {
        id: 'avd:Pixel_9',
        platform: 'android',
        kind: 'avd',
        name: 'Pixel 9',
        runtime: null,
        state: 'shutdown',
      },
    ],
    android: [
      {
        id: 'avd:Pixel_9',
        platform: 'android',
        kind: 'avd',
        name: 'Pixel 9',
        runtime: null,
        state: 'shutdown',
      },
      {
        id: 'avd:Pixel_Tablet',
        platform: 'android',
        kind: 'avd',
        name: 'Pixel Tablet',
        runtime: null,
        state: 'shutdown',
      },
    ],
    'android-on': [
      {
        id: 'android:emulator-5554',
        platform: 'android',
        kind: 'emulator',
        name: 'Pixel 9',
        runtime: null,
        state: 'device',
      },
    ],
    missing: [],
    empty: [],
  }[state] ?? []

const diagnosis = {
  ready: { ios: 'ready', android: 'ready' },
  android: { ios: 'unsupported-platform', android: 'ready' },
  'android-on': { ios: 'ready', android: 'ready' },
  missing: { ios: 'xcode-missing', android: 'sdk-missing' },
  empty: { ios: 'ready', android: 'ready' },
}[state]

/** A made-up shopping list app, drawn as the device's screen. */
async function fakeScreen(dark: boolean): Promise<Uint8Array<ArrayBuffer>> {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const w = 390
  const h = 844

  canvas.width = w
  canvas.height = h
  const bg = dark ? '#111214' : '#f6f6f3'
  const card = dark ? '#1e2024' : '#ffffff'
  const ink = dark ? '#f2f2f2' : '#1b1b1b'
  const soft = dark ? '#9a9da3' : '#6b6b6b'

  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = ink
  ctx.font = '600 15px system-ui'
  ctx.fillText('9:41', 32, 34)
  ctx.font = '700 30px system-ui'
  ctx.fillText('Feira da semana', 24, 110)
  ctx.font = '15px system-ui'
  ctx.fillStyle = soft
  ctx.fillText('6 itens · R$ 48,90', 24, 138)
  const items = [
    ['Tomate', '1 kg', true],
    ['Banana-prata', '1 dúzia', true],
    ['Alface crespa', '1 un.', false],
    ['Queijo minas', '500 g', false],
    ['Pão de forma', '1 un.', false],
    ['Café', '250 g', false],
  ] as const

  items.forEach(([name, qty, done], index) => {
    const y = 170 + index * 74

    ctx.fillStyle = card
    ctx.beginPath()
    ctx.roundRect(16, y, w - 32, 62, 14)
    ctx.fill()
    ctx.strokeStyle = done ? '#f08a24' : soft
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(46, y + 31, 11, 0, Math.PI * 2)
    if (done) {
      ctx.fillStyle = '#f08a24'
      ctx.fill()
    } else ctx.stroke()
    ctx.fillStyle = done ? soft : ink
    ctx.font = '500 17px system-ui'
    ctx.fillText(name, 72, y + 28)
    ctx.fillStyle = soft
    ctx.font = '14px system-ui'
    ctx.fillText(qty, 72, y + 48)
  })
  ctx.fillStyle = '#f08a24'
  ctx.beginPath()
  ctx.roundRect(24, h - 110, w - 48, 54, 27)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = '600 17px system-ui'
  ctx.textAlign = 'center'
  ctx.fillText('Adicionar item', w / 2, h - 77)
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'))

  return new Uint8Array(await blob.arrayBuffer())
}

let appearance = theme
let lastInput: unknown = null

Object.assign(window, {
  api: {
    appSetNativeTheme: () => Promise.resolve(),
    mobileSimulator: async (
      channel: string,
      _team: string,
      input: { appearance?: 'light' | 'dark'; input?: unknown },
    ) => {
      if (channel === 'mobile-simulator:diagnose') return { ok: true, value: diagnosis }
      if (channel === 'mobile-simulator:list') return { ok: true, value: devices }
      if (channel === 'mobile-simulator:screenshot')
        return { ok: true, value: await fakeScreen(appearance === 'dark') }
      if (channel === 'mobile-simulator:appearance' && input.appearance)
        appearance = input.appearance
      if (channel === 'mobile-simulator:input') lastInput = input.input

      return { ok: true, value: true }
    },
    savePastedAttachments: async (payload: {
      files?: { name: string; type: string; bytes: ArrayBuffer }[]
    }) =>
      (payload.files ?? []).map(
        (file, index) =>
          `/tmp/pasted-attachments/${String(Date.now())}-${String(index)}-${file.name}`,
      ),
    readImageAttachment: async () => ({ url: `data:image/png;base64,iVBORw0KGgo=` }),
  },
  mobileSimulatorLastInput: () => lastInput,
})

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
const { createRoot } = await import('react-dom/client')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { SimulatorErrorBoundary } =
  await import('../../src/mexerica/mobile-simulator/SimulatorErrorBoundary')
const { MobileSimulatorPanel } =
  await import('../../src/mexerica/mobile-simulator/MobileSimulatorPanel')

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <main className="flex h-full bg-surface-canvas p-2 text-main">
      <div className="flex h-full w-[440px] flex-col overflow-hidden rounded-lg bg-surface-sheet">
        <SimulatorErrorBoundary>
          <MobileSimulatorPanel
            teamId="equipe-ficticia"
            ownerId="aba-1"
            sessionId="conversa-ficticia"
          />
        </SimulatorErrorBoundary>
      </div>
    </main>
  </ThemeProvider>,
)
