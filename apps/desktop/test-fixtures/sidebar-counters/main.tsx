// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Boots the sidebar counters preview fixture after applying the theme and styles.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
localStorage.removeItem('mexerica.style')
if (params.get('counters') === 'off') localStorage.setItem('mexerica.sidebar.statusCounters', 'off')
else localStorage.removeItem('mexerica.sidebar.statusCounters')
document.documentElement.classList.toggle('light', theme === 'light')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
await import('./preview')
