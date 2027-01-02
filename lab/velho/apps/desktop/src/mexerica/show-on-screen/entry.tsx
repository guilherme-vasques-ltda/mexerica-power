import '@fontsource-variable/nunito'
import '../../index.css'
import './page.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { ThemeProvider } from '../../hooks/ThemeProvider'

import { AskPanelPage } from './AskPanelPage'
import { RegionSelect } from './RegionSelect'

import type { ShowOnScreenPageApi } from '../../../shared/mexerica/show-on-screen'

const page = (window as unknown as { showOnScreen: ShowOnScreenPageApi }).showOnScreen
const root = document.getElementById('root')

if (localStorage.getItem('mexerica.style') === 'classic')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')

if (root)
  createRoot(root).render(
    <StrictMode>
      <ThemeProvider isolated>
        {new URLSearchParams(location.search).get('page') === 'select' ? (
          <RegionSelect page={page} />
        ) : (
          <AskPanelPage page={page} />
        )}
      </ThemeProvider>
    </StrictMode>,
  )
