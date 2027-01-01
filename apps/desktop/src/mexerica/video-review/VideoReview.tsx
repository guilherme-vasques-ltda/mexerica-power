import { MessageSquare } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

import { accountLeft } from '../../app/accountStorage'
import { saveClipboardFiles } from '../../components/agent/panel/composerClipboard'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { captureFrame, cropImage } from './frames'
import { videoReview } from './preference'
import { ReviewEditor } from './ReviewEditor'
import { ReviewNote } from './ReviewNote'
import { reviewDraft } from './reviewNotes'
import { changeReview, useReview } from './reviewStore'

import type { Note } from './reviewNotes'
import type { ReviewPlayback, ReviewSource } from './frames'
import type { Edit } from './ReviewEditor'
import type { VisualizePromptActions } from '../../components/agent/visualize/visualizePromptContext'
import type { RefObject } from 'react'

let lastNote = 0

type Props = {
  /** Where the comments wait, from `reviewKey`: they outlive this panel. */
  review: string
  name: string
  playback: RefObject<ReviewPlayback | null>
  append: VisualizePromptActions['insert']
  onAdded?: () => void
  ready?: boolean
  canCapture?: boolean
}

export function VideoReview(props: Props) {
  return videoReview.use() ? <ReviewPanel key={props.review} {...props} /> : null
}

function ReviewPanel({ review, name, playback, append, onAdded, ready = true, canCapture }: Props) {
  const id = useId()
  const active = useRef(false)
  const add = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  const { notes, edit, expanded } = useReview(review)
  const [opened, setOpened] = useState<number>()
  const [busy, setBusy] = useState(false)

  useLayoutEffect(() => {
    active.current = true

    return () => {
      active.current = false
    }
  }, [])

  // The field or button that had the focus is gone: go on from here, not from the whole viewer.
  useEffect(() => {
    if (!refocus.current || busy || edit) return
    refocus.current = false
    add.current?.focus()
  }, [busy, edit, notes])

  const canContinue = () => active.current && !accountLeft()
  const setEdit = (next?: Edit) => changeReview(review, (saved) => ({ ...saved, edit: next }))
  const sourceOf = () => {
    const { key, ...source }: ReviewSource = playback.current?.source?.() ?? {
      key: name,
      label: name,
    }

    // The content, not the object: undoing a change brings back the version it was.
    return { ...source, key: typeof key === 'string' ? key : JSON.stringify(key) }
  }

  async function start(capture: boolean) {
    const player = playback.current
    const time = player?.mark()

    if (!player || time === undefined || !Number.isFinite(time) || time < 0) return
    const source = sourceOf()
    const versioned = Boolean(player.source)
    const note: Edit = { id: ++lastNote, time, text: '', source }

    setOpened(note.id)
    if (capture) {
      setBusy(true)
      try {
        note.image = await captureFrame(player)
      } catch {
        if (canContinue()) toast.error(t('This frame could not be captured.'))
      }
      setBusy(false)
    }
    changeReview(review, (saved) => ({
      ...saved,
      edit: saved.edit ?? note,
      versions:
        versioned && !saved.versions.includes(source.key)
          ? [...saved.versions, source.key]
          : saved.versions,
    }))
  }

  async function save() {
    if (!edit) return
    const { crop, ...note } = edit

    setBusy(true)
    try {
      const saved: Note = {
        ...note,
        text: note.text.trim(),
        image: note.image && crop ? await cropImage(note.image, crop) : note.image,
      }

      refocus.current = true
      changeReview(review, (current) => ({
        ...current,
        edit: undefined,
        notes: [...current.notes.filter((entry) => entry.id !== saved.id), saved].sort(
          (a, b) => a.time - b.time || a.id - b.id,
        ),
      }))
    } catch {
      if (canContinue()) toast.error(t('This frame could not be captured.'))
    }
    setBusy(false)
  }

  async function addToDraft() {
    setBusy(true)
    try {
      const files = notes.flatMap((note) =>
        note.image
          ? [
              new File([note.image], `video-frame-${crypto.randomUUID().slice(0, 8)}.png`, {
                type: note.image.type,
              }),
            ]
          : [],
      )
      const paths = files.length ? await saveClipboardFiles(files) : []

      if (!canContinue()) return
      append(reviewDraft(notes, paths), paths)
      changeReview(review, (saved) => ({ ...saved, notes: [], expanded: false }))
      onAdded?.()
    } catch (error) {
      if (canContinue())
        toast.apiError(t('Could not attach files'), error, { fallback: t('Try again.') })
    } finally {
      setBusy(false)
    }
  }

  function seekNote(note: Note) {
    const source = sourceOf()

    if (
      source.key !== note.source.key ||
      source.label !== note.source.label ||
      note.time < (source.min ?? 0) ||
      note.time > (source.max ?? Infinity)
    ) {
      toast.info(t('Open the version and scene for this comment.'))

      return
    }
    playback.current?.seek(note.time)
  }

  return (
    <div
      data-video-review=""
      data-private-area=""
      className="min-h-0 min-w-0 overflow-y-auto rounded-lg bg-surface-raised p-2 text-main"
    >
      <Button
        size="sm"
        variant="ghost"
        aria-controls={id}
        aria-expanded={expanded}
        disabled={busy}
        onClick={() => changeReview(review, (saved) => ({ ...saved, expanded: !expanded }))}
      >
        <MessageSquare size={15} className="text-link" aria-hidden />
        {t('Video review')}
        {notes.length > 0 && <span className="text-xs tabular-nums">{notes.length}</span>}
      </Button>
      {expanded && (
        <div id={id} className="space-y-2 p-1">
          <div className="flex flex-wrap gap-2">
            <Button
              ref={add}
              size="sm"
              variant="secondary"
              disabled={busy || !!edit || !ready}
              onClick={() => void start(false)}
            >
              {t('Add comment')}
            </Button>
            {canCapture && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || !!edit || !ready}
                onClick={() => void start(true)}
              >
                {t('Screenshot')}
              </Button>
            )}
          </div>
          {edit && (
            <ReviewEditor
              edit={edit}
              change={(next) => {
                refocus.current = !next
                setEdit(next)
              }}
              onSave={() => void save()}
              busy={busy}
              focus={opened === edit.id}
            />
          )}
          {notes.length > 0 && (
            <>
              <ul className="space-y-1">
                {notes.map((note) => (
                  <ReviewNote
                    key={note.id}
                    note={note}
                    seek={() => seekNote(note)}
                    edit={() => {
                      setOpened(note.id)
                      setEdit(note)
                    }}
                    remove={() => {
                      refocus.current = true
                      changeReview(review, (saved) => ({
                        ...saved,
                        notes: saved.notes.filter((entry) => entry.id !== note.id),
                      }))
                    }}
                    disabled={busy || !!edit}
                    showSource={note.source.label !== name}
                  />
                ))}
              </ul>
              <Button size="sm" onClick={() => void addToDraft()} disabled={busy || !!edit}>
                {t('Add to draft')}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
