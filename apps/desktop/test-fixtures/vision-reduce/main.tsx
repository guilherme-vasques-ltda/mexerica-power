// Preview of the Vision dialog and its Reduce attached images switch, with made-up data:
// ?theme=light|dark and ?state=on|off|toolarge.
import '@fontsource-variable/nunito'

import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'

import type { VisionProvider } from '../../src/mexerica/vision/types'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const state = params.get('state') ?? 'on'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
localStorage.setItem('mexerica.vision.reduceImages', state === 'on' ? '1' : '0')
document.documentElement.classList.toggle('light', theme === 'light')

const providers: VisionProvider[] = [
  { id: 'exemplo', name: 'Nuvem de exemplo', host: 'api.exemplo.test', models: ['visao-1'] },
]

Object.assign(window, {
  api: {
    visionProviders: () => Promise.resolve(providers),
    visionAnalyze: () => Promise.resolve({ ok: true, text: '' }),
    visionCancel: () => Promise.resolve(),
  },
})

const noop = () => {}

function longScreenshot() {
  const bytes = new Uint8Array(6 * 1024 * 1024)
  const view = new DataView(bytes.buffer)

  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  view.setUint32(16, 1080)
  view.setUint32(20, 8000)
  bytes.set([8, 6, 0, 0, 0], 24)

  return new File([bytes], 'captura-longa.png', { type: 'image/png' })
}

await import('../../src/index.css')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { VisionDialog } = await import('../../src/mexerica/vision/VisionDialog')

export function Fixture() {
  useEffect(() => {
    if (state !== 'toolarge') return
    const timer = setInterval(() => {
      const input = document.querySelector('input[type="file"]')

      if (!(input instanceof HTMLInputElement)) return
      clearInterval(timer)
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [longScreenshot()],
      })
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }, 50)

    return () => clearInterval(timer)
  }, [])

  return (
    <ToastProvider>
      <VisionDialog onClose={noop} onInsert={noop} />
    </ToastProvider>
  )
}

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(<Fixture />)
