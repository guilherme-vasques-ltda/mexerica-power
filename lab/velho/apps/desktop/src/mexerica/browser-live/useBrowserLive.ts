import { useCallback, useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { BrowserLiveRequest, BrowserLiveTab } from '../../../shared/mexerica/browser-profiles'

export type BrowserScope = Pick<BrowserLiveRequest, 'session' | 'team'>
export type BrowserAction = 'open' | 'pause' | 'resume' | 'stop'

/** A view of this dock on this computer only. Never send tab metadata through chat. */
export function useBrowserLive({ session, team }: BrowserScope) {
  const [tabs, setTabs] = useState<BrowserLiveTab[]>([])
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<BrowserAction>()
  const serial = useRef(0)
  const pending = useRef(false)
  const refresh = useCallback(async () => {
    const revision = ++serial.current

    try {
      const result = await window.api.browserLive({ action: 'list', session, team })

      if (revision !== serial.current) return
      setTabs(result.tabs)
      setFailed(false)
    } catch (err) {
      if (revision !== serial.current) return
      setTabs([])
      setFailed(true)
      toast.apiError(t('Could not load the browser preview'), err, { fallback: t('Try again.') })
    }
  }, [session, team])

  useEffect(() => {
    if (!window.api?.browserLive || !window.api.onBrowserLiveChanged) return
    const unsubscribe = window.api.onBrowserLiveChanged(() => void refresh())

    const initial = serial.current

    queueMicrotask(() => {
      if (initial === serial.current) void refresh()
    })

    return () => {
      serial.current++
      if (typeof unsubscribe === 'function') unsubscribe()
    }
  }, [refresh])

  const run = async (id: number, action: BrowserAction) => {
    if (pending.current) return
    pending.current = true
    setBusy(action)
    const revision = ++serial.current

    try {
      const result = await window.api.browserLive({ session, team, id, action })

      if (revision === serial.current) setTabs(result.tabs)
    } catch (err) {
      toast.apiError(t('Could not update browser control'), err, { fallback: t('Try again.') })
      if (revision === serial.current) await refresh()
    } finally {
      pending.current = false
      setBusy(undefined)
    }
  }

  return { tabs, failed, busy, refresh, run }
}
