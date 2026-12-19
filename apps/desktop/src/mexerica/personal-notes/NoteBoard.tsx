import { Pin } from 'lucide-react'

import { t } from '../../i18n'
import { categoryLabel } from '../personal-areas/categories'

import { when } from './actions'

import type { NoteSummary } from './contract'
import type { RefObject } from 'react'

/** The cards of the notes shown, pinned ones first in their own group, as in a pinboard. */
export function NoteBoard({
  notes,
  layout,
  label,
  busy,
  empty,
  selected,
  cards,
  onOpen,
}: {
  notes: NoteSummary[]
  layout: 'list' | 'grid'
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
  const className = `personal-area-rows is-notes ${layout === 'grid' ? 'is-board-grid' : 'is-board-list'}`

  function moveFocus(event: React.KeyboardEvent, id: string) {
    const index = order.findIndex((row) => row.id === id)
    const next =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? order[index + 1]
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? order[index - 1]
          : undefined

    if (!next) return
    event.preventDefault()
    cards.current.get(next.id)?.focus()
  }

  const card = (note: NoteSummary) => (
    <li key={note.id}>
      <button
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
        {(note.title || !note.preview) && <span>{note.title || t('Untitled note')}</span>}
        {note.preview && <span className="personal-area-card-text">{note.preview}</span>}
        <span className="personal-area-card-meta">
          {note.pinned && <Pin className="size-3" aria-label={t('Pinned')} />}
          {note.category && <em>{categoryLabel('notes', note.category)}</em>}
          <small>{when(note.updatedAt)}</small>
        </span>
      </button>
    </li>
  )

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
      <h2 className="personal-area-board-heading">{t('Pinned')}</h2>
      <ul aria-label={t('Pinned')} aria-busy={busy} className={className}>
        {pinned.map(card)}
      </ul>
      {others.length > 0 && (
        <>
          <h2 className="personal-area-board-heading">{t('Others')}</h2>
          <ul aria-label={label} aria-busy={busy} className={className}>
            {others.map(card)}
          </ul>
        </>
      )}
    </>
  )
}
