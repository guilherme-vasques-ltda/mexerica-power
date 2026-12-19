import { useEffect, useState } from 'react'

import { ThemeProvider } from '../../hooks/ThemeProvider'

import { desktopBridge } from './desktop-bridge.ts'
import { sky } from './copy.ts'
import { SkybergaHudApp } from './SkybergaHudApp'

import type { SkybergaDictation, UseSkybergaDictation } from './dictation.ts'

// The chat owns the microphone and the account. No general Desktop API in this partition.
const usePanelDictation: UseSkybergaDictation = ({ onText }) => {
  const [bridge] = useState(() => desktopBridge())
  const [kind, setKind] = useState<SkybergaDictation['phase']['kind']>('idle')

  useEffect(
    () =>
      bridge?.host.onVoice((update) => {
        if (update.type === 'phase') setKind(update.phase)
        else onText(update.text, { send: false })
      }),
    [bridge, onText],
  )

  return {
    available: Boolean(bridge),
    phase: { kind },
    start: () => bridge?.host.request({ type: 'startVoice' }),
    stop: () => bridge?.host.request({ type: 'stopVoice' }),
    cancel: () => bridge?.host.request({ type: 'cancelVoice' }),
  }
}

export function DesktopHud() {
  const [bridge] = useState(() => desktopBridge())
  const [conversationId, setConversation] = useState<string | null>(null)
  const [inkVisible, setInkVisible] = useState(false)
  const [quickNotice, setQuickNotice] = useState<string>()

  useEffect(() => {
    let live = true

    void bridge?.host.context().then((id) => {
      if (live) setConversation(id)
    })

    return () => {
      live = false
    }
  }, [bridge])
  useEffect(() => bridge?.host.onInk?.(({ visible }) => setInkVisible(visible)), [bridge])

  if (!bridge || !conversationId) return null
  const { api, host, resizeContent } = bridge

  return (
    <ThemeProvider isolated>
      <SkybergaHudApp
        cornerStatus
        inkCount={inkVisible ? 1 : 0}
        onClearInk={() => host.request({ type: 'clearInk' })}
        api={api}
        conversationId={conversationId}
        theme="inherit"
        useDictation={usePanelDictation}
        onContentSize={resizeContent}
        localNotice={quickNotice}
        onSend={(text) => {
          setQuickNotice(undefined)
          if (!host.sendText) return host.request({ type: 'send', text })

          void host.sendText(text).then((result) => {
            if (result)
              setQuickNotice(
                sky(
                  result === 'quick_paused'
                    ? 'Skyberga is paused. Resume before running commands.'
                    : result === 'quick_not_allowed'
                      ? 'Switch to Act mode to run this instant command.'
                      : result === 'quick_find_term_not_written'
                        ? 'Find opened. Type the search term yourself; Skyberga did not write it.'
                        : 'This instant command is not available on this device. Try asking Skyberga normally.',
                ),
              )
          })
        }}
        onClose={() => host.request({ type: 'close' })}
        onReleaseFocus={() => host.request({ type: 'releaseFocus' })}
        onOpenLiveSettings={() => host.request({ type: 'settings', part: 'live' })}
        onOpenSettings={(part) => host.request({ type: 'settings', part })}
      />
    </ThemeProvider>
  )
}
