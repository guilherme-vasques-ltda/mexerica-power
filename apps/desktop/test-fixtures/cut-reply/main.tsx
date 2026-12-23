// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Boots the cut reply preview after applying the language, theme and style.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
if (params.get('style') === 'classic') {
  localStorage.setItem('mexerica.style', 'classic')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
} else localStorage.removeItem('mexerica.style')
document.documentElement.classList.toggle('light', theme === 'light')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
await import('./preview')
