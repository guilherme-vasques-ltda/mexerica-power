// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { setLocale, t } from './shared/i18n'
import { createBrandWordmark, ICONS } from './shared/icons'
import { applyTheme, loadSettings } from './shared/storage'

const root = document.getElementById('root') as HTMLElement

async function run(): Promise<void> {
  const settings = await loadSettings()

  setLocale(settings.language)
  applyTheme(settings.theme)

  root.replaceChildren()
  const card = document.createElement('div')

  card.className = 'mic-sheet'
  card.appendChild(createBrandWordmark(26))

  const badge = document.createElement('div')

  badge.className = 'mic-icon-badge'
  badge.innerHTML = ICONS.mic

  const h1 = document.createElement('h1')

  h1.textContent = t('micTitle')

  const statusEl = document.createElement('p')

  statusEl.textContent = '…'
  card.append(badge, h1, statusEl)
  root.appendChild(card)

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })

    stream.getTracks().forEach((tr) => tr.stop())
    badge.classList.add('ok')
    badge.innerHTML = ICONS.check
    statusEl.textContent = t('micGranted')
  } catch {
    badge.classList.add('err')
    statusEl.textContent = t('micDenied')
  }
}

void run()
