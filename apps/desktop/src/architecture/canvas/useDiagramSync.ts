import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors.ts'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n/index.ts'
import { pollWhileVisible } from '../../lib/pollWhileVisible'
import { mapPatch, mapWriteMode, readMapUpdate } from '../mapProtocol'

import type { Snapshot } from './helpers'
import type { Diagram } from '../schema'
import type { Dispatch, RefObject, SetStateAction } from 'react'

type Args = {
  teamId: string
  initial: Diagram
  diagram: Diagram
  setDiagram: Dispatch<SetStateAction<Diagram>>
  diagramRef: RefObject<Diagram>
  onRenameRef: RefObject<((name: string) => void) | undefined>
  setPast: Dispatch<SetStateAction<Snapshot[]>>
  setFuture: Dispatch<SetStateAction<Snapshot[]>>
  dragSnap: RefObject<Snapshot | null>
}

export function useDiagramSync({
  teamId,
  initial,
  diagram,
  setDiagram,
  diagramRef,
  onRenameRef,
  dragSnap,
  setPast,
  setFuture,
}: Args) {
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const baseline = useRef(initial)
  const saving = useRef(false)
  const [tick, setTick] = useState(0)
  const retry = () => setTick((n) => n + 1)
  // The edit that waits out the pause below, and whether the map was closed.
  const waiting = useRef<(() => void) | undefined>(undefined)
  const closed = useRef(false)

  // Before the effect that saves: closing the map ends the wait, not the edit.
  useEffect(() => {
    closed.current = false

    return () => {
      closed.current = true
      waiting.current?.()
    }
  }, [])

  useEffect(() => {
    onRenameRef.current?.(diagram.name)
  }, [diagram.name, onRenameRef])

  // Serialize writes. An edit made in flight is diffed against the last acknowledged snapshot.
  useEffect(() => {
    if (saving.current || diagram === baseline.current) return
    const base = baseline.current

    if (mapWriteMode(base) === 'read-only') return
    const patch = mapPatch(base, diagram)

    if (!patch) {
      // Undo before the debounce can restore the same contents with a new object.
      setDiagram(baseline.current)
      setSaveState('idle')

      return
    }
    setSaveState('saving')
    const save = () => {
      waiting.current = undefined
      saving.current = true
      api
        .archSaveDiagram(teamId, diagram.id, patch)
        .then((saved) => {
          baseline.current = {
            ...diagram,
            updatedAt: saved.updatedAt,
            capabilities: saved.capabilities,
          }
          setDiagram((local) => (local === diagram ? saved : local))
          if (diagramRef.current === diagram) baseline.current = saved
          setSaveState('saved')
          retry()
          // Nothing draws a closed map again to send what changed during this save.
          if (!closed.current || diagramRef.current === diagram) return
          const rest = mapPatch(baseline.current, diagramRef.current)

          return rest ? api.archSaveDiagram(teamId, diagram.id, rest) : undefined
        })
        .catch((e: unknown) => {
          setSaveState('error')
          // Without an answer the edit still waits: closing the map sends it once more.
          if (parseAtlasError(e).code === undefined) waiting.current = save
          toast.apiError(
            t('Failed to save diagram'),
            e,
            // The map says it itself while it is open.
            closed.current ? { fallback: t('Check your connection and try again.') } : undefined,
          )
        })
        .finally(() => {
          saving.current = false
        })
    }
    const timer = setTimeout(save, 600)

    waiting.current = save

    return () => {
      clearTimeout(timer)
      waiting.current = undefined
    }
  }, [diagram, teamId, tick, setDiagram, diagramRef])

  // A stale poll must never replace a local draft, even during the debounce or after a failure.
  useEffect(() => {
    let alive = true
    let reading = false
    const poll = async () => {
      const base = baseline.current
      const clean = () =>
        alive &&
        !saving.current &&
        !dragSnap.current &&
        baseline.current === base &&
        diagramRef.current === base

      if (reading || !clean()) return
      reading = true
      try {
        const remote = await readMapUpdate(base, api)

        if (!remote || !clean()) return
        baseline.current = remote
        setPast([])
        setFuture([])
        setDiagram(remote)
      } finally {
        reading = false
      }
    }
    const stop = pollWhileVisible(() => void poll().catch(() => {}), 2000)

    return () => {
      alive = false
      stop()
    }
  }, [teamId, dragSnap, diagramRef, setPast, setFuture, setDiagram])

  return { saveState, retry }
}
