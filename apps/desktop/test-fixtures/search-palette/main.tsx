// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Boots the ⌘K preview fixture after applying the theme and styles.
import '@fontsource-variable/nunito'

const theme = new URLSearchParams(location.search).get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
localStorage.removeItem('mexerica.style')
document.documentElement.classList.toggle('light', theme === 'light')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
await import('./preview')
