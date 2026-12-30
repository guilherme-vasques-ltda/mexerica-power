import { useEffect, useRef, useState } from 'react'

import { useCropPreview } from './useCropPreview.ts'

import type { PointAndAskMessage } from './PointAndAskCard'
import type { SkybergaPreloadApi } from './preload-adapter.ts'
import type { useHudSession } from './useHudSession.ts'

type Options = {
  api: SkybergaPreloadApi
  hud: ReturnType<typeof useHudSession>
  now: () => number
  /** What was written goes to the conversation. */
  onSend: (text: string) => void
  setDraft: (next: (kept: string) => string) => void
}

const NONE: ReadonlySet<string> = new Set()

/**
 * The crop being checked in the panel, and what the person decides about it. Each decision is
 * about one selection, by name, and there is one per selection: sending and discarding share
 * the same lock, so main hears one answer, whichever click came first. At that click the card
 * leaves the page and its preview is let go, without waiting for main. What main says later
 * about that selection changes nothing of another one: not its card, not its preview, and not
 * what the person is writing.
 */
export function useHudCrop({ api, hud, now, onSend, setDraft }: Options) {
  const { snapshot } = hud
  // The crop main refused to send, and the words offered back to the box, if any were.
  const [unsent, setUnsent] = useState<{ of: string; words: string | null } | null>(null)
  // The crop on its way to the conversation, until main says it arrived or not.
  const [sending, setSending] = useState<string | null>(null)
  // Every crop already answered or discarded here, each by its own name: closing one never
  // reopens another.
  const [closed, setClosed] = useState(NONE)
  // The same names, readable at the click: a crop is decided once.
  const decided = useRef(new Set<string>())
  // The last crop decided here and the one main has pending now: how a late answer knows the
  // person has moved on to another crop.
  const lastDecided = useRef<string | null>(null)
  const pendingNow = useRef<string | null>(null)
  const pending = snapshot?.state === 'confirming_crop' ? snapshot.selection : null
  const pendingId = pending?.selectionId ?? null
  const selection = pending && !closed.has(pending.selectionId) ? pending : null
  const preview = useCropPreview(api.getCropPreviewSrc, selection, now)
  const confirm = (selectionId: string, confirmed: boolean, cropOnly?: true) =>
    hud.scoped((scope) => ({
      ...scope,
      type: 'confirmPointingCrop',
      selectionId,
      confirmed,
      ...(confirmed && cropOnly && { cropOnly }),
    }))

  useEffect(() => {
    pendingNow.current = pendingId
  }, [pendingId])

  /** Claims the one decision of a crop and takes it off the page. False if it was taken. */
  function close(selectionId: string): boolean {
    if (decided.current.has(selectionId)) return false
    decided.current.add(selectionId)
    lastDecided.current = selectionId
    // By name: a read still out no longer counts, and no other crop's preview is touched.
    preview.drop(selectionId)
    setClosed((kept) => new Set(kept).add(selectionId))

    return true
  }

  /** Whether, since this crop was decided, another one came to the page or was decided. */
  const movedOn = (selectionId: string) =>
    lastDecided.current !== selectionId ||
    (pendingNow.current !== null && pendingNow.current !== selectionId)

  async function answer({ text, withCrop }: PointAndAskMessage) {
    if (!selection || !close(selection.selectionId)) return
    const { selectionId } = selection

    setUnsent(null)
    if (withCrop) setSending(selectionId)
    const reply = await confirm(selectionId, withCrop, text ? undefined : true)

    setSending((now) => (now === selectionId ? null : now))

    if (!withCrop || reply?.ok) {
      if (text) onSend(text)

      return
    }
    // Main did not send the crop, and that is said. The words go back to the box only if the
    // person is still where they were: with another crop on the page, the box is not this
    // answer's to write in, and nothing typed since is ever written over.
    const words = text !== '' && !movedOn(selectionId) ? text : null

    setUnsent({ of: selectionId, words })
    if (words !== null) setDraft((kept) => (kept.trim() ? kept : words))
  }

  function discard() {
    if (!selection || !close(selection.selectionId)) return
    void confirm(selection.selectionId, false)
  }

  // Only with no crop on screen, in a live session.
  const said = unsent !== null && !selection && snapshot !== null && snapshot.state !== 'stopped'

  return {
    selection,
    preview,
    /** The question and its crop are on their way: nothing is paused, it is just not there yet. */
    sending: sending !== null,
    /** Whether to say that a crop was not sent. */
    unsent: said,
    /** That crop's question, when it was offered back to the box. */
    unsentWords: said ? unsent.words : null,
    forgetUnsent: () => setUnsent(null),
    answer,
    discard,
  }
}
