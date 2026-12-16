import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { capability, newOperation, request } from './client'

import type { Command, Operation, Reply, Snapshot, TaskScope } from './contract'

type Load =
  | { kind: 'loading' | 'denied' | 'unreachable' }
  | { kind: 'ready'; snapshot: Snapshot; teamName?: string }
type Rejected = Extract<Reply, { ok: false }>

const unreachable = (status: number) => status === 0 || status >= 500
const subscribe = (notify: () => void) => {
  window.addEventListener('online', notify)
  window.addEventListener('offline', notify)

  return () => {
    window.removeEventListener('online', notify)
    window.removeEventListener('offline', notify)
  }
}
const connected = () => navigator.onLine

export function usePersonalTasks({ teamId, userId, server }: TaskScope) {
  const online = useSyncExternalStore(subscribe, connected)
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Rejected>()
  const [pending, setPending] = useState<Operation>()
  const run = useRef(0)
  const writing = useRef<Operation | undefined>(undefined)
  const ask = useCallback(
    (operation: Parameters<typeof request>[1]) => request({ teamId, userId, server }, operation),
    [teamId, userId, server],
  )

  const reload = useCallback(
    async (checkCapability = true) => {
      const current = ++run.current
      const update = (next: Load) => {
        if (run.current === current) setLoad(next)
      }
      const flag = checkCapability ? await ask({ kind: 'capability' }) : undefined
      const enabled = flag?.ok ? capability(flag.value) : null

      if (flag && !enabled) {
        update({ kind: !flag.ok && unreachable(flag.status) ? 'unreachable' : 'denied' })

        return
      }
      if (run.current !== current) return
      const response = await ask({ kind: 'snapshot' })

      if (!response.ok) {
        update({ kind: unreachable(response.status) ? 'unreachable' : 'denied' })

        return
      }
      if (run.current === current) {
        const snapshot = response.value as Snapshot

        setLoad((previous) => ({
          kind: 'ready',
          snapshot,
          teamName:
            enabled?.teamName ?? (previous.kind === 'ready' ? previous.teamName : undefined),
        }))
      }
    },
    [ask],
  )

  useEffect(() => {
    if (!online) return
    const onFocus = () => {
      if (!writing.current) void reload()
    }

    onFocus()
    window.addEventListener('focus', onFocus)
    const interval = window.setInterval(onFocus, 30_000)

    return () => {
      run.current += 1
      window.removeEventListener('focus', onFocus)
      window.clearInterval(interval)
    }
  }, [online, reload])

  async function send(operation: Operation) {
    if (writing.current || !online || load.kind !== 'ready') return false
    writing.current = operation
    ++run.current
    setBusy(true)
    setError(undefined)
    try {
      const response = await ask({ kind: 'apply', operation })

      if (!response.ok) {
        const retryable = unreachable(response.status) || response.code === 'personal_tasks_busy'

        setPending(retryable ? operation : undefined)
        setError(response)
        if (
          !retryable &&
          ((response.status >= 401 && response.status <= 404) || response.status === 409)
        )
          await reload()

        return false
      }
      setPending(undefined)
      await reload(false)

      return true
    } finally {
      if (writing.current === operation) writing.current = undefined
      setBusy(false)
    }
  }

  return {
    load,
    online,
    busy,
    error,
    pending,
    reload: () => reload(),
    submit: (command: Command) => send(newOperation(command)),
    retry: () => (pending ? send(pending) : Promise.resolve(false)),
    clear: () => {
      setError(undefined)
      setPending(undefined)
    },
  }
}
