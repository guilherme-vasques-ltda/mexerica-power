import { useQuery } from '@tanstack/react-query'
import {
  Archive,
  BarChart3,
  LayoutGrid,
  List,
  Mic,
  NotebookPen,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { EmptyState } from '../../components/EmptyState'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { canRecordLocalMeeting, useLocalMeetingPhase } from '../meetings/localMeetingHooks'
import { LocalMeetingSetup } from '../meetings/LocalMeetingRecorder'
import { categoriesFor, inCategory } from '../personal-areas/categories'
import { CategoryBar } from '../personal-areas/CategoryBar'

import { notesSearchQuery } from './client'
import { NewNoteModal } from './NewNoteModal'
import { NoteBoard } from './NoteBoard'
import { NoteLoader } from './NoteLoader'
import { NotesInsightsPanel } from './NotesInsightsPanel'
import { useAskedNote } from './openNote'

import type { NotesScope, NoteSummary } from './contract'
import type { OpenNote } from './NoteEditor'
import '../personal-areas/personal-areas.css'
import './notes.css'

type Props = { scope: NotesScope }

export function NotesContent({
  scope,
  notes,
  teamName,
  offline,
  extras,
  summary,
}: Props & {
  notes: NoteSummary[]
  teamName?: string
  offline: boolean
  extras: boolean
  summary: boolean
}) {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [layout, setLayout] = useState<'list' | 'grid'>('list')
  const [selected, setSelected] = useState<string>()
  const [writing, setWriting] = useState(false)
  const [archived, setArchived] = useState(false)
  const [showInsights, setShowInsights] = useState(false)
  const [recordSetup, setRecordSetup] = useState(false)
  const meetingPhase = useLocalMeetingPhase()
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
  const shown = source.filter(
    (note) => inCategory('notes', note.category, category) && Boolean(note.archived) === archived,
  )
  const title = notes.find((note) => note.id === selected)?.title

  async function choose(id: string | undefined) {
    if (id === selected) return
    if (open.current && !(await open.current.flush())) {
      setLeaving(id ?? null)

      return
    }
    setSelected(id)
  }

  useAskedNote(scope.teamId, (id) => void choose(id))

  function close() {
    const id = selected

    void choose(undefined).then(() => {
      if (id) requestAnimationFrame(() => cards.current.get(id)?.focus())
    })
  }

  const newNote = (
    <Button size="sm" disabled={offline} onClick={() => setWriting(true)}>
      <Plus className="size-4" aria-hidden />
      {t('New note')}
    </Button>
  )

  return (
    <div
      className="personal-area is-board"
      data-personal-notes=""
      data-reading={selected ? true : undefined}
    >
      <div className="personal-area-list">
        <header className="flex flex-wrap items-start gap-2">
          <div className="personal-area-title min-w-0 flex-1">
            <h1>{archived ? t('Archived notes') : t('Notes')}</h1>
            <p>
              {teamName ? t('Private · {team}', { team: teamName }) : t('Private in this team')}
            </p>
            {offline && (
              <p role="status">
                {t('No connection. Your changes stay here and saving waits until it is back.')}
              </p>
            )}
          </div>
          {extras && (
            <IconButton
              label={archived ? t('Back to notes') : t('Archived notes')}
              icon={archived ? <NotebookPen aria-hidden /> : <Archive aria-hidden />}
              aria-pressed={archived}
              onClick={() => setArchived(!archived)}
            />
          )}
          <IconButton
            label={layout === 'list' ? t('Show as cards') : t('Show as list')}
            icon={layout === 'list' ? <LayoutGrid aria-hidden /> : <List aria-hidden />}
            onClick={() => setLayout(layout === 'list' ? 'grid' : 'list')}
          />
          <IconButton
            label={t('Summary')}
            icon={<BarChart3 aria-hidden />}
            aria-pressed={showInsights}
            onClick={() => setShowInsights((open) => !open)}
          />
          {canRecordLocalMeeting() && (
            <Button
              size="sm"
              variant="secondary"
              aria-expanded={recordSetup}
              disabled={offline || meetingPhase !== 'idle'}
              onClick={() => setRecordSetup((value) => !value)}
            >
              <Mic className="size-3.5" aria-hidden />
              {t('Record meeting')}
            </Button>
          )}
          {newNote}
        </header>
        {recordSetup && (
          <LocalMeetingSetup
            scope={scope}
            disabled={offline}
            summary={summary}
            onClose={() => setRecordSetup(false)}
            onSaved={(noteId) => {
              setCategory('meetings')
              setArchived(false)
              void choose(noteId)
            }}
          />
        )}
        {showInsights && <NotesInsightsPanel notes={notes} />}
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
                className="text-[13px] placeholder:text-tertiary"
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
            <NoteBoard
              notes={shown}
              layout={layout}
              label={query ? t('Search results') : t('Notes')}
              busy={query ? found.isFetching : undefined}
              empty={
                query
                  ? found.isError
                    ? t('Search is unavailable right now.')
                    : found.isFetching
                      ? t('Searching…')
                      : t('No note has this text.')
                  : archived
                    ? t('No archived notes.')
                    : t('No note in this category.')
              }
              selected={selected}
              cards={cards}
              onOpen={(id) => void choose(id)}
            />
          </>
        )}
      </div>
      {selected && (
        <section
          key={selected}
          className="personal-area-sheet"
          aria-label={title || t('Untitled note')}
        >
          <div className="mx-auto max-w-[764px]">
            <header className="flex items-center gap-2 px-6 py-4 text-[13px] text-secondary">
              <NotebookPen className="size-4" aria-hidden />
              <span className="flex-1">
                {t('Notes')} · {t('Private in this team')}
              </span>
              <IconButton label={t('Close')} icon={<X aria-hidden />} onClick={close} />
            </header>
            {offline && (
              <p className="px-6 text-[13px]" role="status">
                {t('No connection. Your changes stay here and saving waits until it is back.')}
              </p>
            )}
            <NoteLoader
              scope={scope}
              id={selected}
              categories={categories}
              register={register}
              offline={offline}
              summary={summary}
              onGone={() => setSelected(undefined)}
              onBack={close}
            />
          </div>
        </section>
      )}
      {writing && (
        <NewNoteModal
          scope={scope}
          categories={categories}
          category={category}
          offline={offline}
          extras={extras}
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
