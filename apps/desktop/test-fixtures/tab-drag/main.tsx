// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Tab strip with made-up titles, for screenshots: vite --config vite.tab-drag-preview.config.mjs
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/nunito'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('atlas.theme', theme)
document.documentElement.classList.toggle('light', theme === 'light')
document.documentElement.lang = 'pt-BR'

await import('../../src/index.css')
const { Strip } = await import('./preview')
const root = document.getElementById('root')

if (root) createRoot(root).render(<Strip />)
