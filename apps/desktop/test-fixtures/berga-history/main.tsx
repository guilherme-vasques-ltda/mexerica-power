// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Boots the history preview after applying the theme and styles.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
document.documentElement.classList.toggle('light', theme === 'light')

await import('../../src/index.css')
await import('./preview')
