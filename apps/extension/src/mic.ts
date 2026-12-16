// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MEXERICA_SYMBOL_SVG } from './shared/brand'
import { setLocale, t } from './shared/i18n'
import { applyTheme, loadSettings } from './shared/storage'

const root = document.getElementById('root') as HTMLElement

async function run(): Promise<void> {
  const settings = await loadSettings()

  setLocale(settings.language)
  applyTheme(settings.theme)

  root.innerHTML = `
    <div class="page-card">
      <div class="brand-header">
        <span class="brand-icon">${MEXERICA_SYMBOL_SVG}</span>
        <h1>${t('micTitle')}</h1>
      </div>
      <p id="mic-status" class="muted">…</p>
    </div>
  `
  const status = root.querySelector('#mic-status') as HTMLElement

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })

    for (const track of stream.getTracks()) track.stop()
    status.textContent = t('micGranted')
  } catch {
    status.textContent = t('micDenied')
  }
}

void run()
