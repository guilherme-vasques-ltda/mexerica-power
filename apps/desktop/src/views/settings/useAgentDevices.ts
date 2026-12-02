// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useBoxCapability } from '../../mexerica/box-capability-query'

import { BOX_CREATING_POLL_MS } from './boxPresentation'

import type { AgentDeviceList } from '../../api'

const MAX_RETRY_MS = 30_000

/**
 * The signed-in user's devices. Loads on mount, on `reload` and when the window shows again;
 * polls again after the delay `poll` returns (0: not at all), never while the window is hidden, and backs off after
 * failures until a list arrives, even when `poll` would not poll it. A new `key` starts over
 * from no list, so a caller never reads one taken before its change.
 */
export function useAgentDevices(
  poll: (list: AgentDeviceList) => number,
  key = '',
  {
    metrics = false,
    enabled = true,
    teamId,
  }: { metrics?: boolean; enabled?: boolean; teamId?: string } = {},
) {
  const user = useCurrentUser()
  const scope = JSON.stringify([user?.id, teamId, key, metrics])
  const [state, setState] = useState<{
    scope: string
    list: AgentDeviceList | null
    error: boolean
  } | null>(null)
  const [revision, setRevision] = useState(0)
  const pollRef = useRef(poll)
  const inFlight = useRef<Promise<void> | null>(null)

  // The latest predicate, read by the timer below without restarting it.
  useEffect(() => {
    pollRef.current = poll
  })

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let waiting = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    const schedule = (ms: number) => {
      if (!document.hidden) timer = setTimeout(load, ms)
    }
    const onError = () => {
      if (cancelled) return
      setState((current) => ({
        scope,
        list:
          current?.scope === scope && current.list
            ? { ...current.list, boxAvailable: false }
            : null,
        error: true,
      }))
      failures += 1
      schedule(Math.min(BOX_CREATING_POLL_MS * 2 ** failures, MAX_RETRY_MS))
    }
    const onSuccess = (next: AgentDeviceList) => {
      if (cancelled) return
      failures = 0
      setState({ scope, list: next, error: false })
      const delay = pollRef.current(next)

      if (delay > 0) schedule(delay)
    }
    const resume = () => {
      waiting = false
      if (!cancelled) load()
    }
    const load = () => {
      clearTimeout(timer)
      if (cancelled || document.hidden) return
      // Reload / key changes cancel the old subscriber, not the underlying request.
      // Wait for it, then fetch fresh data for the current effect instead of reusing its result.
      if (inFlight.current) {
        if (!waiting) {
          waiting = true
          void inFlight.current.then(resume)
        }

        return
      }
      const request = api
        .boxListDevices({ metrics, teamId })
        .then(onSuccess, onError)
        .finally(() => {
          inFlight.current = null
        })

      inFlight.current = request
    }
    const onVisible = () => {
      clearTimeout(timer)
      if (!document.hidden) load()
    }

    load()
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [revision, scope, metrics, enabled, teamId])

  return {
    list: enabled && state?.scope === scope ? state.list : null,
    error: enabled && state?.scope === scope && state.error,
    reload: useCallback(() => setRevision((value) => value + 1), []),
  }
}

/** Whether this backend can make Boxes; false until it says so. Needs no team. */
export function useBoxAvailable(): boolean {
  return useBoxCapability() === true
}
