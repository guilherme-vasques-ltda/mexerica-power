// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Clock, Pin, Users } from 'lucide-react'

import {
  MEETINGS_CATEGORY,
  readMeetingPreview,
} from '../../../../../packages/personal-areas/src/meeting-note'

import { t } from '../../i18n'
import { categoryLabel } from '../personal-areas/categories'

import { when } from './actions'
import { draftKey, hasDraft } from './drafts'
import { NoteActions } from './NoteActions'

import type { MeetingCardPreview } from '../../../../../packages/personal-areas/src/meeting-note'
import type { NotesScope, NoteSummary } from './contract'
import type { RefObject } from 'react'

/** The server sends the first 240 characters of each note; a longer one ends mid-text. */
const PREVIEW_LENGTH = 240
const sentence = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1)

/** Duration and who took part on one quiet line, then what was said as a quote. */
function MeetingCardBody({ meeting }: { meeting: MeetingCardPreview }) {
  const shown = meeting.participants.slice(0, 2).join(', ')
  const more = meeting.participants.length - 2

  return (
    <>
      <span className="personal-area-card-facts">
        <span>
          <Clock className="size-3" aria-hidden />
          {meeting.duration}
        </span>
        {shown && (
          <span>
            <Users className="size-3" aria-hidden />
            {more > 0 ? `${shown} ${t('+{count} more', { count: more })}` : shown}
          </span>
        )}
      </span>
      {meeting.excerpt && <span className="personal-area-card-quote">{meeting.excerpt}</span>}
    </>
  )
}

/** The cards of the notes shown, pinned ones first in their own group, as in a pinboard. */
export function NoteBoard({
  notes,
  layout,
  label,
  busy,
  empty,
  selected,
  cards,
  actions,
  onOpen,
}: {
  notes: NoteSummary[]
  layout: 'list' | 'grid'
  actions?: NotesScope
  label: string
  busy?: boolean
  empty: string
  selected?: string
  cards: RefObject<Map<string, HTMLButtonElement>>
  onOpen: (id: string) => void
}) {
  const pinned = notes.filter((note) => note.pinned)
  const others = notes.filter((note) => !note.pinned)
  const order = [...pinned, ...others]
  const className = `notes-wall is-board-${layout}`

  function moveFocus(event: React.KeyboardEvent, id: string) {
    const rtl = event.currentTarget.matches(':dir(rtl)')
    const index = order.findIndex((row) => row.id === id)
    const next =
      event.key === 'ArrowDown' || event.key === (rtl ? 'ArrowLeft' : 'ArrowRight')
        ? order[index + 1]
        : event.key === 'ArrowUp' || event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')
          ? order[index - 1]
          : undefined

    if (!next) return
    event.preventDefault()
    cards.current.get(next.id)?.focus()
  }

  const card = (note: NoteSummary) => {
    const meeting =
      note.category === MEETINGS_CATEGORY && note.preview
        ? readMeetingPreview(note.preview, note.preview.length >= PREVIEW_LENGTH)
        : null

    const canChange = actions && !hasDraft(draftKey(actions, note.id))

    return (
      <li key={note.id} className="note-tile" data-color={note.color || undefined}>
        <button
          className="note-open"
          type="button"
          data-color={note.color || undefined}
          ref={(element) => {
            if (element) cards.current.set(note.id, element)
            else cards.current.delete(note.id)
          }}
          aria-current={note.id === selected ? 'true' : undefined}
          onClick={() => onOpen(note.id)}
          onKeyDown={(event) => moveFocus(event, note.id)}
        >
          {(note.title || !note.preview) && (
            <span className="note-title">{note.title || t('Untitled note')}</span>
          )}
          {meeting ? (
            <MeetingCardBody meeting={meeting} />
          ) : (
            note.preview && <span className="personal-area-card-text">{note.preview}</span>
          )}
          <span className="personal-area-card-meta">
            {note.pinned && !canChange && <Pin className="size-3" aria-label={t('Pinned')} />}
            {note.category && <em>{categoryLabel('notes', note.category)}</em>}
            <small>{sentence(when(note.updatedAt))}</small>
          </span>
        </button>
        {canChange && <NoteActions note={note} scope={actions} />}
      </li>
    )
  }

  if (notes.length === 0)
    return (
      <ul aria-label={label} aria-busy={busy} className={className}>
        <li className="personal-area-empty">{empty}</li>
      </ul>
    )
  if (pinned.length === 0)
    return (
      <ul aria-label={label} aria-busy={busy} className={className}>
        {others.map(card)}
      </ul>
    )

  return (
    <>
      <h2 className="notes-heading">
        {t('Pinned')} {pinned.length}
      </h2>
      <ul aria-label={t('Pinned')} aria-busy={busy} className={className}>
        {pinned.map(card)}
      </ul>
      {others.length > 0 && (
        <>
          <h2 className="notes-heading">
            {t('Others')} {others.length}
          </h2>
          <ul aria-label={label} aria-busy={busy} className={className}>
            {others.map(card)}
          </ul>
        </>
      )}
    </>
  )
}
