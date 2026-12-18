import { useQuery } from '@tanstack/react-query'
import { LayoutGrid, List, NotebookPen, Plus, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { EmptyState } from '../../components/EmptyState'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { categoriesFor, categoryLabel, inCategory } from '../personal-areas/categories'
import { CategoryBar } from '../personal-areas/CategoryBar'

import { when } from './actions'
import { notesSearchQuery } from './client'
import { NewNoteModal } from './NewNoteModal'
import { NoteLoader } from './NoteLoader'

import type { NotesScope, NoteSummary } from './contract'
import type { OpenNote } from './NoteEditor'
import '../personal-areas/personal-areas.css'

type Props = { scope: NotesScope }

export function NotesContent({
  scope,
  notes,
  teamName,
  offline,
}: Props & { notes: NoteSummary[]; teamName?: string; offline: boolean }) {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [layout, setLayout] = useState<'list' | 'grid'>('grid')
  const [selected, setSelected] = useState<string>()
  const [writing, setWriting] = useState(false)
  const [leaving, setLeaving] = useState<string | null>()
  const open = useRef<OpenNote | null>(null)
  const register = useCallback((note: OpenNote | null) => {
    open.current = note
  }, [])
  const cards = useRef(new Map<string, HTMLButtonElement>())
  const found = useQuery(notesSearchQuery(scope, query), queryClient)

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250)

    return () => window.clearTimeout(timer)
  }, [search])

  const categories = useMemo(
    () =>
      categoriesFor(
        'notes',
        notes.map((note) => note.category),
      ),
    [notes],
  )
  const source = query ? (found.data ?? []) : notes
  const shown = source.filter((note) => inCategory('notes', note.category, category))
  const title = notes.find((note) => note.id === selected)?.title

  async function choose(id: string | undefined) {
    if (id === selected) return
    if (open.current && !(await open.current.flush())) {
      setLeaving(id ?? null)

      return
    }
    setSelected(id)
  }

  function close() {
    const id = selected

    void choose(undefined).then(() => {
      if (id) cards.current.get(id)?.focus()
    })
  }

  function moveFocus(event: React.KeyboardEvent, id: string) {
    const index = shown.findIndex((row) => row.id === id)
    const next =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? shown[index + 1]
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? shown[index - 1]
          : undefined

    if (!next) return
    event.preventDefault()
    cards.current.get(next.id)?.focus()
  }

  const newNote = (
    <Button size="sm" disabled={offline} onClick={() => setWriting(true)}>
      <Plus className="size-4" aria-hidden />
      {t('New note')}
    </Button>
  )

  return (
    <div className="personal-area is-board" data-personal-notes="">
      <div className="personal-area-list">
        <header className="flex flex-wrap items-start gap-2">
          <div className="personal-area-title min-w-0 flex-1">
            <h1>{t('Notes')}</h1>
            <p>
              {teamName ? t('Private · {team}', { team: teamName }) : t('Private in this team')}
            </p>
            {offline && (
              <p role="status">
                {t('No connection. Your changes stay here and saving waits until it is back.')}
              </p>
            )}
          </div>
          <IconButton
            label={layout === 'list' ? t('Show as cards') : t('Show as list')}
            icon={layout === 'list' ? <LayoutGrid aria-hidden /> : <List aria-hidden />}
            onClick={() => setLayout(layout === 'list' ? 'grid' : 'list')}
          />
          {newNote}
        </header>
        {notes.length === 0 && !query ? (
          <EmptyState
            icon={NotebookPen}
            title={t('No notes yet')}
            description={t('Keep ideas, lists and reminders here. Only you can see them.')}
            primaryAction={{
              label: t('New note'),
              icon: Plus,
              disabled: offline,
              onClick: () => setWriting(true),
            }}
          />
        ) : (
          <>
            <InputGroup className="flex h-9 w-full max-w-[560px] items-center gap-2 self-center rounded-lg border border-main bg-surface px-3">
              <Search className="size-3.5 text-tertiary" aria-hidden />
              <InputGroupInput
                className="text-[13px]"
                type="search"
                aria-label={t('Search notes')}
                placeholder={t('Search title and text')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </InputGroup>
            <CategoryBar
              label={t('Categories')}
              categories={categories}
              value={category}
              total={notes.length}
              onChange={setCategory}
            />
            <ul
              aria-label={query ? t('Search results') : t('Notes')}
              aria-busy={query ? found.isFetching : undefined}
              className={`personal-area-rows is-notes ${layout === 'grid' ? 'is-board-grid' : 'is-board-list'}`}
            >
              {shown.map((note) => (
                <li key={note.id}>
                  <button
                    type="button"
                    ref={(element) => {
                      if (element) cards.current.set(note.id, element)
                      else cards.current.delete(note.id)
                    }}
                    aria-current={note.id === selected ? 'true' : undefined}
                    onClick={() => void choose(note.id)}
                    onKeyDown={(event) => moveFocus(event, note.id)}
                  >
                    {(note.title || !note.preview) && (
                      <span>{note.title || t('Untitled note')}</span>
                    )}
                    {note.preview && (
                      <span className="personal-area-card-text">{note.preview}</span>
                    )}
                    <span className="personal-area-card-meta">
                      {note.category && <em>{categoryLabel('notes', note.category)}</em>}
                      <small>{when(note.updatedAt)}</small>
                    </span>
                  </button>
                </li>
              ))}
              {shown.length === 0 && (
                <li className="personal-area-empty">
                  {query
                    ? found.isError
                      ? t('Search is unavailable right now.')
                      : found.isFetching
                        ? t('Searching…')
                        : t('No note has this text.')
                    : t('No note in this category.')}
                </li>
              )}
            </ul>
          </>
        )}
      </div>
      <Modal
        open={selected !== undefined}
        title={title || t('Untitled note')}
        titleHidden
        width={680}
        onClose={close}
      >
        {selected && (
          <NoteLoader
            key={selected}
            scope={scope}
            id={selected}
            categories={categories}
            register={register}
            offline={offline}
            onGone={() => setSelected(undefined)}
            onBack={close}
          />
        )}
      </Modal>
      {writing && (
        <NewNoteModal
          scope={scope}
          categories={categories}
          category={category}
          offline={offline}
          onClose={() => setWriting(false)}
        />
      )}
      <ConfirmDialog
        open={leaving !== undefined}
        title={t('Leave without saving?')}
        description={t('This note has changes that are not saved yet.')}
        confirmLabel={t('Discard')}
        destructive
        onConfirm={() => {
          open.current?.discard()
          open.current = null
          setSelected(leaving ?? undefined)
        }}
        onClose={() => setLeaving(undefined)}
      />
    </div>
  )
}
