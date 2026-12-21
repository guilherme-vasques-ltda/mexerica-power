// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Boots the conversation lifecycle preview fixture after applying the theme and styles.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
if (params.get('style') === 'classic') {
  localStorage.setItem('mexerica.style', 'classic')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
} else localStorage.removeItem('mexerica.style')
localStorage.removeItem('mexerica.conversationLifecycle.enabled')
document.documentElement.classList.toggle('light', theme === 'light')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
await import('./preview')
