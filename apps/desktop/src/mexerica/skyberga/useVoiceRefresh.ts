import { useEffect, useState } from 'react'

import type { SkybergaSettingsBridge, SkybergaSettingsState } from './bridge.ts'
import type { Dispatch, RefObject, SetStateAction } from 'react'

/**
 * When main says Live changed, the saved Voice connection is read again: its state is dropped
 * at once, and the returned revision closes any open question that was asked on the old one.
 */
export function useVoiceRefresh(
  bridge: SkybergaSettingsBridge,
  revision: RefObject<number>,
  setSettings: Dispatch<SetStateAction<SkybergaSettingsState | null>>,
): number {
  const [voiceRevision, setVoiceRevision] = useState(0)

  useEffect(() => {
    let active = true
    let latest = 0
    const off = bridge.onLiveChange?.(() => {
      const request = revision.current
      const read = ++latest

      setVoiceRevision((value) => value + 1)
      setSettings((current) =>
        current?.openaiLiveVoiceConnection
          ? { ...current, openaiLiveVoiceConnection: undefined }
          : current,
      )
      void bridge.load().then(
        (loaded) => {
          if (active && read === latest && request === revision.current) setSettings(loaded)
        },
        () => undefined,
      )
    })

    return () => {
      active = false
      off?.()
    }
  }, [bridge, revision, setSettings])

  return voiceRevision
}
