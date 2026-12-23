// Boots the preview after applying the theme, style and language.
import '@fontsource-variable/nunito'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const lang = params.get('lang') ?? 'pt-BR'

localStorage.setItem('nuphos.locale', lang)
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
if (params.get('style') === 'classic')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
document.documentElement.classList.toggle('light', theme === 'light')
document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr'

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
const { Preview } = await import('./preview')

createRoot(document.getElementById('root')!).render(<Preview />)
