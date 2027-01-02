// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { api } from '../api'
import { parseAtlasError } from '../api/errors.ts'
import { toast } from '../components/ui/toast'
import { t } from '../i18n/index.ts'
import { pollWhileVisible } from '../lib/pollWhileVisible'

import { diffDesignOps, mergeDesign } from './designOps'

import type { Design } from './schema'
import type { Dispatch, RefObject, SetStateAction } from 'react'

type Args = {
  teamId: string
  initial: Design
  design: Design
  setDesign: Dispatch<SetStateAction<Design>>
  designRef: RefObject<Design>
  onRenameRef: RefObject<((name: string) => void) | undefined>
  /** The name shown around the canvas; corrected whenever it differs from the design's. */
  shownName?: string | null
  /** True while a drag or draw is live: a merge then would move things under the cursor. */
  busyRef: RefObject<boolean>
  /** Called when a change the undo history does not have (a teammate's, the
   * agent's) takes the design from `from` to `to`. */
  onRemote: (from: Design, to: Design) => void
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

const SAVE_DEBOUNCE_MS = 600
const POLL_MS = 2000

/**
 * Keeps a design in step with the server. Local edits flush as ops (only what
 * changed, so a teammate or the agent editing other objects at the same time
 * is not overwritten); remote edits arrive by polling and are merged under the
 * unsynced local ones.
 */
export function useDesignSync({
  teamId,
  initial,
  design,
  setDesign,
  designRef,
  onRenameRef,
  shownName,
  busyRef,
  onRemote,
}: Args) {
  const [saveState, setSaveState] = useState<SaveState>('idle')
  // Bumped when a save lands, so edits made while it was in flight get their own
  // flush. A failed save waits for the next local edit, or for Try again, instead of
  // retrying forever.
  const [settled, setSettled] = useState(0)
  // The last document the server confirmed. Local edits are diffed against it.
  const baselineRef = useRef<Design>(initial)
  const savingRef = useRef(false)
  // The edit that waits out the pause below, and whether the design was closed.
  const waitingRef = useRef<(() => void) | undefined>(undefined)
  const closedRef = useRef(false)

  // Before the effect that saves: closing the design ends the wait, not the edit.
  useEffect(() => {
    closedRef.current = false

    return () => {
      closedRef.current = true
      waitingRef.current?.()
    }
  }, [])

  // --- flush local edits ---------------------------------------------------
  useEffect(() => {
    const ops = diffDesignOps(baselineRef.current, design)

    if (ops.length === 0) {
      if (!savingRef.current) setSaveState((s) => (s === 'saved' ? s : 'idle'))

      return
    }
    setSaveState('saving')
    const save = () => {
      waitingRef.current = undefined
      if (savingRef.current) return
      const sent = designRef.current
      const pending = diffDesignOps(baselineRef.current, sent)

      if (pending.length === 0) return
      savingRef.current = true
      api
        .designsApplyOps(teamId, sent.id, pending)
        .then((saved) => {
          baselineRef.current = saved
          onRemote(sent, saved)
          // The server's copy may carry a teammate's edits too; replay what
          // moved here since the send on top of it, and flush that next.
          setDesign((local) => (local === sent ? saved : mergeDesign(sent, local, saved)))
          setSaveState('saved')
          setSettled((n) => n + 1)
          // Nothing draws a closed design again to send what changed during this save.
          const rest = closedRef.current ? diffDesignOps(sent, designRef.current) : []

          return rest.length > 0 ? api.designsApplyOps(teamId, sent.id, rest) : undefined
        })
        .catch((e: unknown) => {
          setSaveState('error')
          // Without an answer the edit still waits: closing the design sends it once more.
          if (parseAtlasError(e).code === undefined) waitingRef.current = save
          toast.apiError(
            t('Failed to save design'),
            e,
            // The design says it itself while it is open.
            closedRef.current ? { fallback: t('Check your connection and try again.') } : undefined,
          )
        })
        .finally(() => {
          savingRef.current = false
        })
    }
    const timer = setTimeout(save, SAVE_DEBOUNCE_MS)

    waitingRef.current = save

    return () => {
      clearTimeout(timer)
      waitingRef.current = undefined
    }
  }, [design, settled, teamId, designRef, setDesign, onRemote])

  // A link to an open design resets the breadcrumb to a placeholder without
  // remounting the canvas, so compare on every change rather than on mount.
  useEffect(() => {
    if (shownName !== design.name) onRenameRef.current?.(design.name)
  }, [shownName, design.name, onRenameRef])

  // --- pick up remote edits -------------------------------------------------
  useEffect(() => {
    const poll = () => {
      if (savingRef.current || busyRef.current) return
      const base = baselineRef.current

      // The stamp is a few bytes; the document carries every screen's HTML.
      api
        .designsStamp(teamId, initial.id)
        .then((stamp) =>
          stamp.updatedAt === baselineRef.current.updatedAt &&
          stamp.reviewId === baselineRef.current.reviewId
            ? null
            : api.designsGet(teamId, initial.id),
        )
        .then((remote) => {
          if (
            savingRef.current ||
            busyRef.current ||
            base !== baselineRef.current ||
            !remote ||
            (remote.updatedAt === baselineRef.current.updatedAt &&
              remote.reviewId === baselineRef.current.reviewId)
          )
            return
          const local = designRef.current
          const merged = mergeDesign(base, local, remote)

          // What changes on the canvas, not on the server: an edit of ours that
          // the server has and the baseline lacks is not someone else's.
          onRemote(local, merged)
          baselineRef.current = remote
          setDesign(merged)
          if (merged.name !== local.name) onRenameRef.current?.(merged.name)
        })
        .catch(() => {})
    }

    return pollWhileVisible(poll, POLL_MS)
  }, [teamId, initial.id, designRef, busyRef, onRenameRef, setDesign, onRemote])

  // Direct text edits use a conditional PUT; adopting its response must not
  // enqueue a second, unconditional upsert of the same screen.
  const adopt = (saved: Design) => {
    const base = baselineRef.current

    if (
      savingRef.current ||
      base.updatedAt > saved.updatedAt ||
      diffDesignOps(base, designRef.current).length
    )
      return
    onRemote(designRef.current, saved)
    baselineRef.current = saved
    setDesign(saved)
    setSaveState('saved')
  }

  return { saveState, adopt, retry: () => setSettled((n) => n + 1) }
}
