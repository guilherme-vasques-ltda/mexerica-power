import { useEffect, useRef, useState } from 'react'

import type { SkybergaSettingsState, SkybergaShortcuts } from './bridge.ts'
import type { LiveConfig } from './live-bridge.ts'
import type { SkybergaPreloadApi } from './preload-adapter.ts'

/** What Settings says of Live: the config the person chose, whole, and whether they allowed it. */
export type HudLiveSettings = {
  config: LiveConfig | null
  consent: boolean
  voiceConnection: SkybergaSettingsState['openaiLiveVoiceConnection']
}

type Read = {
  api: SkybergaPreloadApi
  read: number
  change: number
  allowAct: boolean
  live: HudLiveSettings
}

/**
 * Act stays off until main says Settings allows it, and goes off again the moment a new read
 * starts: only the answer to the read in course, saying `allowAct` is true, turns it on. The
 * same holds for Live: what the person chose and allowed is known only from the read in
 * course, and while it is not known Live cannot be started. The shortcuts are only shown.
 */
export function useHudSettings(api: SkybergaPreloadApi, refresh: number) {
  const [change, setChange] = useState(0)

  useEffect(() => api.settings.onLiveChange?.(() => setChange((n) => n + 1)), [api])
  const [last, setLast] = useState<Read | null>(null)
  const [shortcuts, setShortcuts] = useState<SkybergaShortcuts>()
  const [windowsLive, setWindowsLive] = useState(false)

  useEffect(() => {
    let live = true

    api.settings.load().then(
      (loaded) => {
        if (!live) return
        const config = loaded.liveConfig ?? null

        setLast({
          api,
          read: refresh,
          change,
          allowAct: loaded.enabled && loaded.allowAct,
          // A permission counts only together with the config it was given for.
          live: {
            config,
            consent: loaded.enabled && config !== null && loaded.liveConsent === true,
            voiceConnection: loaded.openaiLiveVoiceConnection,
          },
        })
        setShortcuts(loaded.shortcuts)
        setWindowsLive(loaded.windowsLive === true)
      },
      // Not knowing is not permission.
      () => live && setLast(null),
    )

    return () => {
      live = false
    }
  }, [api, refresh, change])

  // Read against the read in course, so the permission is gone in the render a new one starts.
  const now = last?.api === api && last.read === refresh && last.change === change ? last : null

  return { actAllowed: now?.allowAct === true, windowsLive, live: now?.live ?? null, shortcuts }
}

/** Tells the host the size the content needs, so a fixed window never cuts the panel. */
export function useContentSize(
  onContentSize: ((size: { width: number; height: number }) => void) | undefined,
) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = ref.current

    if (!element || !onContentSize || typeof ResizeObserver === 'undefined') return
    const report = () => {
      const { width, height } = element.getBoundingClientRect()

      onContentSize({ width: Math.ceil(width), height: Math.ceil(height) })
    }
    const observer = new ResizeObserver(report)

    report()
    observer.observe(element)

    return () => observer.disconnect()
  }, [onContentSize])

  return ref
}
