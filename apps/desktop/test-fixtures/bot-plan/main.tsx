// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Boots the Bot's step list preview fixture after applying the theme and styles.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
document.documentElement.classList.toggle('light', theme === 'light')

await import('../../src/index.css')
await import('./preview')
