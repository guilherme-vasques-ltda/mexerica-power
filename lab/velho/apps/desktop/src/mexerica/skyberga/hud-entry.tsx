import '@fontsource-variable/nunito'
import '../../index.css'
import './hud-window.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { DesktopHud } from './DesktopHud'

const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <StrictMode>
      <DesktopHud />
    </StrictMode>,
  )
