// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Boots the send key and shortcut search preview after applying the theme and styles.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const classic = params.get('style') === 'classic'

if (params.get('os') === 'mac') {
  const userAgent = navigator.userAgent

  Object.defineProperty(navigator, 'userAgent', { get: () => `${userAgent} Macintosh` })
  Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
}

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
if (classic) localStorage.setItem('mexerica.style', 'classic')
else localStorage.removeItem('mexerica.style')
if (params.get('mode') === 'newline')
  localStorage.setItem('mexerica.composerSendKey', 'enter-for-newline')
else localStorage.removeItem('mexerica.composerSendKey')
document.documentElement.classList.toggle('light', theme === 'light')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (classic) document.documentElement.setAttribute('data-mexerica-style', 'classic')
await import('./preview')
