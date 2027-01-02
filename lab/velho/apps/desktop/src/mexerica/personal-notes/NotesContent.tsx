// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { NotebookPen, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { EmptyState } from '../../components/EmptyState'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { LocalMeetingSetup } from '../meetings/LocalMeetingRecorder'
import { categoriesFor, inCategory } from '../personal-areas/categories'
import { CategoryBar } from '../personal-areas/CategoryBar'

import { notesSearchQuery } from './client'
import { NewNoteModal } from './NewNoteModal'
import { NoteBoard } from './NoteBoard'
import { NoteLoader } from './NoteLoader'
import { NotesInsightsPanel } from './NotesInsightsPanel'
import { NotesToolbar } from './NotesToolbar'
import { useAskedNote } from './openNote'

import type { NotesScope, NoteSummary } from './contract'
import type { OpenNote } from './NoteEditor'
import '../personal-areas/personal-areas.css'
import './notes.css'
import './note-board.css'

type Props = { scope: NotesScope; onOpenTask?: (id: string) => void }

export function NotesContent({
  scope,
  notes,
  teamName,
  offline,
  extras,
  summary,
  onOpenTask,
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
  const [layout, setLayout] = useState<'list' | 'grid'>('grid')
  const [selected, setSelected] = useState<string>()
  const [writing, setWriting] = useState(false)
  const [archived, setArchived] = useState(false)
  const [showInsights, setShowInsights] = useState(false)
  const [recordSetup, setRecordSetup] = useState(false)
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
  const visible = useMemo(
    () => notes.filter((note) => Boolean(note.archived) === archived),
    [notes, archived],
  )
  const filters = useMemo(
    () =>
      categoriesFor(
        'notes',
        visible.map((note) => note.category),
      ),
    [visible],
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

  return (
    <div
      className="personal-area is-board"
      data-layout={selected ? 'list' : layout}
      data-personal-notes=""
      data-reading={selected ? true : undefined}
    >
      <div className="personal-area-list">
        <NotesToolbar
          teamName={teamName}
          offline={offline}
          extras={extras}
          archived={archived}
          toggleArchive={() => {
            setCategory('')
            setArchived(!archived)
          }}
          grid={layout === 'grid'}
          toggleLayout={selected ? undefined : () => setLayout(layout === 'list' ? 'grid' : 'list')}
          insights={showInsights}
          toggleInsights={() => setShowInsights(!showInsights)}
          recording={recordSetup}
          toggleRecording={() => setRecordSetup(!recordSetup)}
          search={search}
          onSearch={setSearch}
          onCreate={() => setWriting(true)}
        />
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
          />
        ) : (
          <>
            <CategoryBar
              label={t('Categories')}
              categories={filters}
              value={category}
              total={visible.length}
              onChange={setCategory}
            />
            <NoteBoard
              notes={shown}
              layout={selected ? 'list' : layout}
              actions={extras && !selected && !writing && !offline ? scope : undefined}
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
              onOpenTask={onOpenTask}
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
          onClose={(saved) => {
            setWriting(false)
            if (saved) {
              setArchived(false)
              setSearch('')
              setQuery('')
              setCategory('')
            }
          }}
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
