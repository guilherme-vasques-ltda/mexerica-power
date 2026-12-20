// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef, useState } from 'react'

import { simulatorCall } from './client.ts'

import type { MobileSimulatorErrorCode } from '../../../shared/mexerica/mobile-simulator.ts'

export const LIVE_FPS = 3
export const LIVE_INTERVAL_MS = Math.round(1000 / LIVE_FPS)
export const FOCUS_PAUSE_MS = 30_000
export const MAX_LIVE_FAILURES = 3

export type UseLiveScreenOptions = {
  teamId: string
  deviceId: string
  enabled: boolean
  visible: boolean
  onError: (code: MobileSimulatorErrorCode) => void
}

export function useLiveScreen({
  teamId,
  deviceId,
  enabled,
  visible,
  onError,
}: UseLiveScreenOptions) {
  const [url, setUrl] = useState<string | null>(null)
  const [frame, setFrame] = useState<Uint8Array<ArrayBuffer> | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [hidden, setHidden] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  )
  const [pausedByInactivity, setPausedByInactivity] = useState(false)
  const urlRef = useRef<string | null>(null)
  const errorRef = useRef(onError)
  const failuresRef = useRef(0)
  const active = enabled && visible && !hidden && !pausedByInactivity && !failed
  const activeRef = useRef(active)
  const targetRef = useRef({ teamId, deviceId })
  const engineRef = useRef<{ wake: () => void; reset: () => void }>({
    wake: () => {},
    reset: () => {},
  })

  useEffect(() => {
    errorRef.current = onError
  }, [onError])

  useEffect(() => {
    if (!url) return

    return () => {
      URL.revokeObjectURL(url)
    }
  }, [url])

  useEffect(() => {
    const onVisibility = () => setHidden(document.visibilityState === 'hidden')

    onVisibility()
    document.addEventListener('visibilitychange', onVisibility)

    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const clear = () => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
    }

    const onBlur = () => {
      clear()
      timer = setTimeout(() => {
        timer = undefined
        setPausedByInactivity(true)
      }, FOCUS_PAUSE_MS)
    }

    const onFocus = () => {
      clear()
      setPausedByInactivity(false)
    }

    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)

    return () => {
      clear()
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
    }
  }, [])

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let inFlight = false
    const clearTimer = () => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
    }

    const schedule = (delay: number) => {
      clearTimer()
      if (stopped || !activeRef.current) return
      timer = setTimeout(() => void tick(), delay)
    }
    const tick = async () => {
      timer = undefined
      if (stopped || inFlight || !activeRef.current) return
      const target = targetRef.current

      inFlight = true
      if (!urlRef.current) setLoading(true)
      const reply = await simulatorCall('mobile-simulator:screenshot', target.teamId, {
        deviceId: target.deviceId,
      })

      inFlight = false

      if (stopped) return
      if (
        targetRef.current.teamId !== target.teamId ||
        targetRef.current.deviceId !== target.deviceId
      ) {
        if (activeRef.current) schedule(0)

        return
      }
      if (!activeRef.current) return
      if (!reply.ok) {
        failuresRef.current += 1
        if (failuresRef.current >= MAX_LIVE_FAILURES) {
          setFailed(true)
          setLoading(false)
          errorRef.current(reply.error)

          return
        }
        schedule(LIVE_INTERVAL_MS)

        return
      }
      failuresRef.current = 0
      const next = URL.createObjectURL(new Blob([reply.value], { type: 'image/png' }))

      urlRef.current = next
      setFrame(reply.value)
      setUrl(next)
      setLoading(false)
      schedule(LIVE_INTERVAL_MS)
    }

    engineRef.current.wake = () => {
      if (stopped) return
      if (!activeRef.current) {
        clearTimer()

        return
      }
      if (inFlight || timer !== undefined) return
      schedule(0)
    }
    engineRef.current.reset = () => {
      clearTimer()
      if (!stopped && activeRef.current && !inFlight) schedule(0)
    }
    schedule(0)

    return () => {
      stopped = true
      clearTimer()
      engineRef.current.wake = () => {}
      engineRef.current.reset = () => {}
    }
  }, [])

  useEffect(() => {
    activeRef.current = active
    engineRef.current.wake()
  }, [active])

  useEffect(() => {
    targetRef.current = { teamId, deviceId }
    failuresRef.current = 0
    urlRef.current = null
    let cancelled = false

    void Promise.resolve().then(() => {
      if (cancelled) return
      setUrl(null)
      setFrame(null)
      setFailed(false)
      setLoading(activeRef.current)
      engineRef.current.reset()
    })

    return () => {
      cancelled = true
    }
  }, [teamId, deviceId])

  const resume = useCallback(() => setPausedByInactivity(false), [])
  const retry = useCallback(() => {
    failuresRef.current = 0
    setFailed(false)
    if (!urlRef.current) setLoading(true)
    engineRef.current.reset()
  }, [])

  return {
    url,
    frame,
    loading,
    failed,
    paused: pausedByInactivity && !failed && !hidden && visible && enabled,
    resume,
    retry,
  }
}
