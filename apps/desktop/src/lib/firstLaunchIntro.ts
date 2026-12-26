// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../i18n/index.ts'
import { BRAND_APP_ICON } from '../mexerica/brandAssets.ts'

import './firstLaunchIntro.css'

/** Shows the app icon over the first window for a moment, then fades it away. */
export function showFirstLaunchIntro() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  let preference: string | null = null

  try {
    preference = localStorage.getItem('atlas.theme')
  } catch {
    // Use the initial light theme when storage is unavailable.
  }
  const light =
    (preference !== 'system' && preference !== 'dark') ||
    (preference === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches)
  const intro = document.createElement('div')
  const icon = document.createElement('img')

  icon.src = BRAND_APP_ICON
  icon.alt = ''
  intro.append(icon)
  intro.setAttribute('role', 'img')
  intro.setAttribute('aria-label', t('Welcome to Nuphos'))
  intro.className = 'first-launch-intro'
  intro.style.background = light ? '#F3E9DA' : '#0F1113'
  let dismissing = false
  const dismiss = () => {
    clearTimeout(timeout)
    window.removeEventListener('keydown', onKeyDown)
    if (dismissing) return
    dismissing = true
    intro.classList.add('is-leaving')
    intro.addEventListener('transitionend', () => intro.remove(), { once: true })
    setTimeout(() => intro.remove(), 500)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') dismiss()
  }
  const timeout = setTimeout(dismiss, 1500)

  window.addEventListener('keydown', onKeyDown)
  document.body.append(intro)
}
