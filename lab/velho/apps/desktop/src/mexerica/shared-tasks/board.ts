import { useCallback, useEffect, useRef, useState } from 'react'

import { POLL_MS, sharedTaskCall } from './useSharedTasks'

import type { SharedTask, TaskOperation, TaskScope } from './contract'

type BoardState =
  { phase: 'loading' | 'offline' | 'unavailable' } | { phase: 'ready'; items: SharedTask[] }

export function useSharedTaskBoard(scope: TaskScope) {
  const [board, setBoard] = useState<BoardState>({ phase: 'loading' })
  const lifetime = useRef(0)
  const latest = useRef(0)
  const writing = useRef(false)
  const blocked = useRef(false)
  const alive = useRef(false)

  const hide = useCallback((phase: 'offline' | 'unavailable') => {
    lifetime.current++
    latest.current++
    writing.current = false
    blocked.current = true
    setBoard({ phase })
  }, [])

  const refresh = useCallback(async () => {
    if (!navigator.onLine) {
      hide('offline')

      return
    }
    if (writing.current) return
    const stamp = ++latest.current
    const response = await sharedTaskCall(scope, { kind: 'list' })

    if (!alive.current || stamp !== latest.current) return
    if (!response.ok) {
      hide([401, 403, 404].includes(response.status) ? 'unavailable' : 'offline')

      return
    }
    const payload = response.value as { items?: SharedTask[] } | null

    if (!Array.isArray(payload?.items)) {
      hide('unavailable')

      return
    }
    blocked.current = false
    setBoard({ phase: 'ready', items: payload.items })
  }, [scope, hide])

  useEffect(() => {
    alive.current = true
    const visible = () => {
      if (!document.hidden) void refresh()
    }
    const offline = () => hide('offline')
    const timer = window.setInterval(() => {
      if (document.hasFocus()) visible()
    }, POLL_MS)

    window.addEventListener('focus', visible)
    window.addEventListener('online', visible)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', visible)
    const initial = window.setTimeout(() => void refresh(), 0)

    return () => {
      alive.current = false
      lifetime.current++
      latest.current++
      window.clearInterval(timer)
      window.clearTimeout(initial)
      window.removeEventListener('focus', visible)
      window.removeEventListener('online', visible)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [hide, refresh])

  async function request(op: Exclude<TaskOperation, { kind: 'list' | 'capability' }>) {
    if (!alive.current || blocked.current || !navigator.onLine) return null
    const write = op.kind === 'create' || op.kind === 'change'

    if (write && writing.current) return null
    const generation = lifetime.current

    if (write) {
      writing.current = true
      latest.current++
    }
    const response = await sharedTaskCall(scope, op)

    if (!alive.current || generation !== lifetime.current) return null
    if (write) writing.current = false
    if (!response.ok && [0, 401, 403, 408].includes(response.status)) {
      hide(response.status === 401 || response.status === 403 ? 'unavailable' : 'offline')

      return null
    }
    if (write || op.kind === 'seen' || (!response.ok && response.status === 404)) void refresh()

    return response
  }

  return { board, request, refresh }
}

export type BoardRequest = ReturnType<typeof useSharedTaskBoard>['request']
