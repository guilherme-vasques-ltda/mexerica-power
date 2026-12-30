import { MessageSquare } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'

import { accountLeft } from '../../app/accountStorage'
import { saveClipboardFiles } from '../../components/agent/panel/composerClipboard'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { copyFrame, frameImage, reviewTime } from './frames'
import { videoReview } from './preference'
import { fullFrame, ReviewImage } from './ReviewImage'

import { ReviewNote } from './ReviewNote'

import type { Note } from './ReviewNote'
import type { Crop, ReviewPlayback } from './frames'
import type { VisualizePromptActions } from '../../components/agent/visualize/visualizePromptContext'
import type { RefObject } from 'react'

type Edit = Note & { frame?: HTMLCanvasElement; crop?: Crop }

export function VideoReview(props: {
  name: string
  playback: RefObject<ReviewPlayback | null>
  append: VisualizePromptActions['insert']
  onAdded?: () => void
  ready?: boolean
  canCapture?: boolean
}) {
  const enabled = videoReview.use()
  const [destination, setDestination] = useState({ append: props.append, generation: 0 })

  if (destination.append !== props.append)
    setDestination({ append: props.append, generation: destination.generation + 1 })

  return enabled ? <ReviewPanel key={destination.generation} {...props} /> : null
}

function ReviewPanel({
  name,
  playback,
  append,
  onAdded,
  ready = true,
  canCapture,
}: Parameters<typeof VideoReview>[0]) {
  const nextId = useRef(0)
  const id = useId()
  const active = useRef(false)
  const [expanded, setExpanded] = useState(false)
  const [notes, setNotes] = useState<Note[]>([])
  const [edit, setEdit] = useState<Edit>()
  const [busy, setBusy] = useState(false)

  useLayoutEffect(() => {
    active.current = true

    return () => {
      active.current = false
    }
  }, [])

  const canContinue = () => active.current && !accountLeft()

  async function start(capture: boolean) {
    const player = playback.current
    const time = player?.mark()

    if (time === undefined || !Number.isFinite(time) || time < 0) return
    const note = { id: ++nextId.current, time, text: '' }

    if (!capture) {
      setEdit(note)
      return
    }
    setBusy(true)
    try {
      const source = player?.frame?.()

      if (!source) throw new Error('No video frame')
      const frame = copyFrame(source)
      const image = await frameImage(frame)

      if (canContinue()) setEdit({ ...note, frame, image })
    } catch {
      if (canContinue()) {
        toast.error(t('This frame could not be captured.'))
        setEdit(note)
      }
    } finally {
      if (canContinue()) setBusy(false)
    }
  }

  async function save() {
    if (!edit) return
    const { id, time, frame, crop, image } = edit
    const text = edit.text.trim()

    setBusy(true)
    try {
      const note = { id, time, text, image: frame && crop ? await frameImage(frame, crop) : image }

      if (!canContinue()) return
      setNotes((previous) =>
        [...previous.filter((entry) => entry.id !== id), note].sort(
          (a, b) => a.time - b.time || a.id - b.id,
        ),
      )
      setEdit(undefined)
    } catch {
      if (canContinue()) toast.error(t('This frame could not be captured.'))
    } finally {
      if (canContinue()) setBusy(false)
    }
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
      if (paths.length !== files.length) throw new Error('Incomplete frame attachments')
      let imageIndex = 0
      const lines = notes.map(({ time, text, image }) => {
        const file = image ? paths[imageIndex++].split(/[\\/]/u).at(-1) : undefined

        return [`[${reviewTime(time)}]`, text, file ? `(${file})` : ''].filter(Boolean).join(' ')
      })

      append([`${t('Video review')} — ${name}`, ...lines].join('\n'), paths)
      setNotes([])
      setExpanded(false)
      onAdded?.()
    } catch (error) {
      if (canContinue())
        toast.apiError(t('Could not attach files'), error, { fallback: t('Try again.') })
    } finally {
      if (canContinue()) setBusy(false)
    }
  }

  return (
    <div
      data-video-review=""
      className="min-h-0 min-w-0 overflow-y-auto rounded-lg bg-surface-raised p-2 text-main"
    >
      <Button
        size="sm"
        variant="ghost"
        aria-controls={id}
        aria-expanded={expanded}
        disabled={busy}
        onClick={() => setExpanded(!expanded)}
      >
        <MessageSquare size={15} className="text-link" aria-hidden />
        {t('Video review')}
        {notes.length > 0 && <span className="text-xs tabular-nums">{notes.length}</span>}
      </Button>
      {expanded && (
        <div id={id} className="space-y-2 p-1">
          <div className="flex flex-wrap gap-2">
            <Button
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
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault()
                if (!busy && (edit.text.trim() || edit.image)) void save()
              }}
            >
              <label className="flex flex-col gap-1 text-xs text-secondary">
                <span>
                  {t('Comment')} <bdi dir="ltr">{reviewTime(edit.time)}</bdi>
                </span>
                <textarea
                  autoFocus
                  rows={2}
                  className={`${fieldClass} resize-y py-1.5`}
                  maxLength={2000}
                  dir="auto"
                  value={edit.text}
                  disabled={busy}
                  onChange={(event) => setEdit({ ...edit, text: event.target.value })}
                />
              </label>
              {edit.image && (
                <ReviewImage
                  image={edit.image}
                  crop={edit.crop}
                  change={(crop) => setEdit({ ...edit, crop })}
                  disabled={busy}
                />
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  type="submit"
                  disabled={busy || !(edit.text.trim() || edit.image)}
                >
                  {t('Save')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  type="button"
                  disabled={busy}
                  onClick={() => setEdit(undefined)}
                >
                  {t('Cancel')}
                </Button>
                {edit.frame && (
                  <Button
                    size="sm"
                    variant="ghost"
                    type="button"
                    disabled={busy}
                    aria-pressed={!!edit.crop}
                    onClick={() => setEdit({ ...edit, crop: edit.crop ? undefined : fullFrame })}
                  >
                    {t('Select region')}
                  </Button>
                )}
                {edit.image && (
                  <Button
                    size="sm"
                    variant="ghost"
                    type="button"
                    disabled={busy}
                    onClick={() => setEdit({ id: edit.id, time: edit.time, text: edit.text })}
                  >
                    {t('Remove screenshot')}
                  </Button>
                )}
              </div>
            </form>
          )}
          {notes.length > 0 && (
            <>
              <ul className="space-y-1">
                {notes.map((note) => (
                  <ReviewNote
                    key={note.id}
                    note={note}
                    seek={() => playback.current?.seek(note.time)}
                    edit={() => setEdit(note)}
                    remove={() => setNotes(notes.filter((entry) => entry.id !== note.id))}
                    disabled={busy || !!edit}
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
