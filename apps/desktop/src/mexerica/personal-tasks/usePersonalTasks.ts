import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { capability, newOperation, request } from './client'
import { LIST_GONE } from './errorCopy'

import type { Command, Feature, Operation, Reply, Snapshot, TaskScope } from './contract'

type Load =
  | { kind: 'loading' | 'denied' | 'unreachable' }
  | {
      kind: 'ready'
      snapshot: Snapshot
      stale: boolean
      teamName?: string
      features: ReadonlySet<Feature>
    }
type Rejected = Extract<Reply, { ok: false }>

/** The server gave no answer of its own: no connection, a timeout, too many requests or an error. */
export const unreachable = (status: number) =>
  status === 0 || status === 408 || status === 429 || status >= 500
const markStale = (previous: Load): Load => {
  if (previous.kind === 'ready') return { ...previous, stale: true }
  if (previous.kind === 'denied') return previous

  return { kind: 'unreachable' }
}
const subscribe = (notify: () => void, stale: () => void) => {
  const offline = () => {
    stale()
    notify()
  }

  window.addEventListener('online', notify)
  window.addEventListener('offline', offline)

  return () => {
    window.removeEventListener('online', notify)
    window.removeEventListener('offline', offline)
  }
}
const connected = () => navigator.onLine
/** The server does not say what is missing. For a list, or a task not created yet, it is the list. */
const explain = (response: Rejected, { kind }: Operation): Rejected =>
  response.status === 404 && (kind.startsWith('list.') || kind === 'item.create')
    ? { ...response, code: LIST_GONE }
    : response

export function usePersonalTasks({ teamId, userId, server }: TaskScope) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const online = useSyncExternalStore(
    useCallback((notify) => subscribe(notify, () => setLoad(markStale)), []),
    connected,
  )
  const [accessVersion, setAccessVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Rejected>()
  const [pending, setPending] = useState<Operation>()
  const run = useRef(0)
  const writing = useRef<Operation | undefined>(undefined)
  const saving = useRef<Promise<boolean>>(undefined)
  const readable = useRef(false)
  const ask = useCallback(
    (operation: Parameters<typeof request>[1]) => request({ teamId, userId, server }, operation),
    [teamId, userId, server],
  )
  const deny = useCallback(() => {
    setLoad({ kind: 'denied' })
    setAccessVersion((version) => version + 1)
    setPending(undefined)
    setError(undefined)
  }, [])

  const reload = useCallback(
    async (checkCapability = true) => {
      const current = ++run.current
      const fail = (transient: boolean) => {
        if (run.current !== current) return
        readable.current = false
        if (transient) setLoad(markStale)
        else deny()
      }
      const flag = checkCapability ? await ask({ kind: 'capability' }) : undefined
      const enabled = flag?.ok ? capability(flag.value) : null

      if (flag && !enabled) {
        fail(!flag.ok && unreachable(flag.status))

        return
      }
      if (run.current !== current) return
      const response = await ask({ kind: 'snapshot' })

      if (!response.ok) {
        fail(unreachable(response.status))

        return
      }
      if (run.current === current && connected()) {
        const snapshot = response.value as Snapshot

        readable.current = true
        setLoad((previous) => ({
          kind: 'ready',
          snapshot,
          stale: false,
          teamName:
            enabled?.teamName ?? (previous.kind === 'ready' ? previous.teamName : undefined),
          features:
            enabled?.features ?? (previous.kind === 'ready' ? previous.features : new Set()),
        }))
      }
    },
    [ask, deny],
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

  const canWrite = online && load.kind === 'ready' && !load.stale

  async function send(operation: Operation) {
    if (writing.current || !canWrite || !connected()) return false
    writing.current = operation
    const current = ++run.current

    setBusy(true)
    setError(undefined)
    try {
      const response = await ask({ kind: 'apply', operation, list: true })

      if (!response.ok) {
        if (response.status >= 401 && response.status <= 403) {
          deny()

          return false
        }
        const transient = unreachable(response.status)
        const retryable = transient || response.code === 'personal_tasks_busy'

        if (transient) setLoad(markStale)
        setPending(retryable ? operation : undefined)
        setError(explain(response, operation))
        // A task or list deleted on another device is refused with 404, like an area no longer
        // available: this read tells them apart, and clears the page if access ended.
        if (!retryable && (response.status === 404 || response.status === 409)) await reload()

        return false
      }
      setPending(undefined)
      // Absent from a server that answers only the revision.
      const { snapshot } = response.value as { snapshot?: Snapshot }

      if (snapshot && run.current === current && connected()) {
        readable.current = true
        setLoad((previous) =>
          previous.kind === 'ready' ? { ...previous, snapshot, stale: false } : previous,
        )
      } else await reload(false)

      return true
    } finally {
      if (writing.current === operation) writing.current = undefined
      setBusy(false)
    }
  }

  function start(operation: Operation) {
    const saved = send(operation)

    if (writing.current === operation) saving.current = saved

    return saved
  }

  /**
   * Waits for the change being saved. False when it failed, so its notice and retry stay, or when
   * the last read of the list did: known here before the next render.
   */
  async function turn() {
    while (writing.current) if (!(await saving.current)) return false

    return readable.current
  }

  return {
    load,
    accessVersion,
    online,
    canWrite,
    busy,
    error,
    pending,
    reload: () => reload(),
    turn,
    submit: (command: Command) => start(newOperation(command)),
    retry: () => (pending ? start(pending) : Promise.resolve(false)),
    clear: () => {
      setError(undefined)
      setPending(undefined)
    },
  }
}
