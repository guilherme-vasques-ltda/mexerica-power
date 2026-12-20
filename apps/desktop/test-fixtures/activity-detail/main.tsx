// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Boots the activity detail preview fixture after applying the theme, level and styles.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
localStorage.setItem('mexerica.activityDetail', params.get('level') ?? 'everything')
localStorage.removeItem('mexerica.style')
document.documentElement.classList.toggle('light', theme === 'light')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
await import('./preview')
