// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/nunito'
import './styles/transitions-root.css'
import './styles/transitions.css'
import './index.css'
import './mexerica/theme/classic.css'
import './mexerica/theme/rtl.css'
import './mexerica/chat/composer-emphasis.css'
import './mexerica/chat/notice-placement.css'
import './mexerica/broadcast-mode/privateMedia.css'
import App from './App.tsx'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import { ToastProvider } from './components/ui/ToastProvider'
import { ThemeProvider } from './hooks/ThemeProvider'
import { locale } from './i18n'
import { initAnalytics } from './lib/analytics'
import { isMac } from './lib/platform'
import { queryClient } from './lib/query/client'
import { syncStepAnimations } from './lib/syncStepAnimations'
import { BroadcastModeHost } from './mexerica/broadcast-mode/BroadcastModeHost'
import { markWindowAway } from './mexerica/chat/windowAway'
import { startClockPreference } from './mexerica/clock-format/preference'
import { EngineUpdateNotice } from './mexerica/engine-updates/EngineUpdateNotice'
import { LocalMeetingIndicator } from './mexerica/meetings/LocalMeetingIndicator'
import { GlobalDictationHost } from './mexerica/voice/GlobalDictationHost'
import { GlobalVoiceInputIndicator } from './mexerica/voice/GlobalVoiceInputIndicator'
import { installChunkPreloadRecovery } from './mexerica/error-recovery/chunkReload'
import { ShowOnScreenHost } from './mexerica/show-on-screen/ShowOnScreenHost'

declare const __E2E_MODULES__: boolean

if (typeof __E2E_MODULES__ !== 'undefined' && __E2E_MODULES__) void import('./mexerica/e2e/modules')

initAnalytics()

if (isMac) {
  document.documentElement.classList.add('platform-darwin')
} else if (navigator.userAgent.includes('Windows')) {
  document.documentElement.classList.add('platform-windows')
} else if (navigator.userAgent.includes('Linux')) {
  document.documentElement.classList.add('platform-linux')
}

// Page zoom (cmd +/-) resizes the layout viewport, so `resize` fires on every
// zoom change. On each: publish the factor for the CSS traffic-light insets
// (they counter-scale to a fixed physical size) and ping main to move the native
// buttons vertically into the zoomed titlebar row.
const onZoomOrResize = () => {
  const factor = window.api.getZoomFactor?.() ?? 1

  document.documentElement.style.setProperty('--zoom-factor', String(factor || 1))
  window.api.notifyZoom?.()
}

const offFullScreen = window.api.onWindowFullScreenChanged?.((fullScreen) => {
  document.documentElement.classList.toggle('window-fullscreen', fullScreen)
})
const offChunkRecovery = installChunkPreloadRecovery()
const offClockPreference = startClockPreference(locale)
const offWindowAway = markWindowAway()
const offStepAnimations = syncStepAnimations()

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    offFullScreen?.()
    offChunkRecovery()
    offClockPreference()
    offWindowAway()
    offStepAnimations()
  })
}

onZoomOrResize()
window.addEventListener('resize', onZoomOrResize)

// The menu bar and notifications come from the main process, which follows this.
window.api.appSetLocale(locale).catch((err: unknown) => {
  console.warn('[i18n] could not report the language to the main process', err)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <ToastProvider>
            <App />
            <GlobalVoiceInputIndicator />
            <GlobalDictationHost />
            <ShowOnScreenHost />
            <LocalMeetingIndicator />
            <EngineUpdateNotice />
            <BroadcastModeHost />
          </ToastProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  </StrictMode>,
)
