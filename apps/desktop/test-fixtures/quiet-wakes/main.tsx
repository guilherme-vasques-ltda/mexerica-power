// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Boots the quiet wakes preview after applying the language, theme and styles.
import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const locale = params.get('locale') === 'ur' ? 'ur' : 'pt-BR'

localStorage.setItem('nuphos.locale', locale)
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('mexerica.berga.quietWakes', params.get('off') ? 'off' : 'on')
localStorage.setItem('mexerica.activityDetail', params.get('level') ?? 'everything')
document.documentElement.classList.toggle('light', theme === 'light')
document.documentElement.dir = locale === 'ur' ? 'rtl' : 'ltr'

await import('../../src/index.css')
await import('./preview')
