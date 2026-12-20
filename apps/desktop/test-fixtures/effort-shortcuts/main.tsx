// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Boots the effort shortcuts preview fixture after applying the theme and styles.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const classic = params.get('style') === 'classic'

if (params.get('os') === 'mac') {
  const userAgent = navigator.userAgent

  Object.defineProperty(navigator, 'userAgent', { get: () => `${userAgent} Macintosh` })
  Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
}

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
if (classic) localStorage.setItem('mexerica.style', 'classic')
else localStorage.removeItem('mexerica.style')
if (params.get('switch') === 'off') localStorage.setItem('mexerica.effortShortcuts', '0')
else localStorage.removeItem('mexerica.effortShortcuts')
document.documentElement.classList.toggle('light', theme === 'light')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (classic) document.documentElement.setAttribute('data-mexerica-style', 'classic')
await import('./preview')
