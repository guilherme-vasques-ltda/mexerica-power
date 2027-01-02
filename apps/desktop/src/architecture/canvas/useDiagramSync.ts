// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors.ts'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n/index.ts'
import { pollWhileVisible } from '../../lib/pollWhileVisible'
import { mapPatch, mapWriteMode, readMapUpdate } from '../mapProtocol'

import { mergeDiagram } from './mergeDiagram'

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

/**
 * Saves `sent`, which was edited from `base`. When someone else saved first,
 * replays this client's changes on theirs and saves that instead.
 */
async function saveMerged(teamId: string, base: Diagram, sent: Diagram) {
  let from = base
  let doc = sent

  for (let attempt = 1; ; attempt++) {
    const patch = mapPatch(from, doc)

    // Nothing left to send: what they saved already has it.
    if (!patch) return { saved: from, merged: from !== base }
    try {
      const saved = await api.archSaveDiagram(teamId, sent.id, patch)

      return { saved, merged: from !== base }
    } catch (e) {
      if (attempt === 3 || parseAtlasError(e).code !== 'diagram_conflict') throw e
      from = await api.archGetDiagram(teamId, sent.id)
      if (mapWriteMode(from) === 'read-only') throw e
      doc = mergeDiagram(base, sent, from)
    }
  }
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
      saveMerged(teamId, base, diagram)
        .then(({ saved, merged }) => {
          const untouched = diagramRef.current === diagram
          // What others saved goes under any edit made since this was sent.
          const onSaved = (local: Diagram) => (merged ? mergeDiagram(diagram, local, saved) : local)

          baseline.current =
            merged || untouched
              ? saved
              : { ...diagram, updatedAt: saved.updatedAt, capabilities: saved.capabilities }
          setDiagram((local) => (local === diagram ? saved : onSaved(local)))
          if (merged) {
            // As when the poll brings a change: an older step would take theirs back.
            setPast([])
            setFuture([])
          }
          setSaveState('saved')
          retry()
          // Nothing draws a closed map again to send what changed during this save.
          if (!closed.current || untouched) return

          return saveMerged(teamId, baseline.current, onSaved(diagramRef.current))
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
  }, [diagram, teamId, tick, setDiagram, setPast, setFuture, diagramRef])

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
