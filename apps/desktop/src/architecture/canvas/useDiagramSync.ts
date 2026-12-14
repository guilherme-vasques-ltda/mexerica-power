import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n/index.ts'
import { mapEdits } from '../mapEdits'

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

  useEffect(() => {
    onRenameRef.current?.(diagram.name)
  }, [diagram.name, onRenameRef])

  // Serialize writes. An edit made in flight is diffed against the last acknowledged snapshot.
  useEffect(() => {
    if (saving.current || diagram === baseline.current) return
    const ops = mapEdits(baseline.current, diagram)

    if (!ops.length) {
      // Undo before the debounce can restore the same contents with a new object.
      setDiagram(baseline.current)
      setSaveState('idle')

      return
    }
    setSaveState('saving')
    const timer = setTimeout(() => {
      saving.current = true
      api
        .archSaveDiagram(teamId, diagram.id, { updatedAt: baseline.current.updatedAt, ops })
        .then((saved) => {
          baseline.current = { ...diagram, updatedAt: saved.updatedAt }
          setDiagram((local) => (local === diagram ? saved : local))
          if (diagramRef.current === diagram) baseline.current = saved
          setSaveState('saved')
          retry()
        })
        .catch((e: unknown) => {
          setSaveState('error')
          toast.apiError(t('Failed to save diagram'), e)
        })
        .finally(() => {
          saving.current = false
        })
    }, 600)

    return () => clearTimeout(timer)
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
        const stamp = await api.archStamp(teamId, base.id)

        if (!clean() || stamp.updatedAt === base.updatedAt) return
        const remote = await api.archGetDiagram(teamId, base.id)

        if (!clean()) return
        baseline.current = remote
        setPast([])
        setFuture([])
        setDiagram(remote)
      } finally {
        reading = false
      }
    }
    const timer = setInterval(() => void poll().catch(() => {}), 2000)

    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [teamId, dragSnap, diagramRef, setPast, setFuture, setDiagram])

  return { saveState, retry }
}
