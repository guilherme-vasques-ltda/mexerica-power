// Settings > Skyberga with made-up data, for screenshots: vite --config vite.skyberga-preview.config.mjs
// ?theme=dark, ?lang=en.
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
document.documentElement.setAttribute('data-mexerica-style', 'classic')
const { SkybergaSettings } = await import('../../src/mexerica/skyberga/SkybergaSettings')
const { createMemorySettingsBridge } = await import('../../src/mexerica/skyberga/memory-settings')

const bridge = createMemorySettingsBridge({
  enabled: true,
  decision: { source: 'byok', consent: true, availability: 'missing_key' },
  liveConfig: {
    provider: 'openai_realtime',
    credentialSource: 'byok',
    voiceEnabled: true,
    videoEnabled: true,
    maxFps: 1,
  },
  liveConsent: false,
  openaiMexericaKeyAvailable: true,
})
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <div className="flex min-h-screen bg-appBg text-main">
    <main className="m-2 flex-1 rounded-2xl border border-main bg-main">
      <div className="mx-auto max-w-[760px] px-8 py-10">
        <SkybergaSettings bridge={bridge} />
      </div>
    </main>
  </div>,
)
