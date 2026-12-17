import { useQuery } from '@tanstack/react-query'
import { LayoutGrid, List, NotebookPen, Plus, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { EmptyState } from '../../components/EmptyState'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { categoriesFor, categoryLabel, inCategory } from '../personal-areas/categories'
import { CategoryBar } from '../personal-areas/CategoryBar'

import { applyOperation, describe, when } from './actions'
import { newOperation, notesSearchQuery } from './client'
import { MAX_BODY } from './contract'
import { NoteLoader } from './NoteLoader'
import { quickFields } from './saver'

import type { NotesOperation, NotesScope, NoteSummary } from './contract'
import type { OpenNote } from './NoteEditor'
import '../personal-areas/personal-areas.css'

type Props = { scope: NotesScope }

export function NotesContent({
  scope,
  notes,
  teamName,
  offline,
}: Props & { notes: NoteSummary[]; teamName?: string; offline: boolean }) {
  const [quick, setQuick] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [layout, setLayout] = useState<'list' | 'grid'>('list')
  const [selected, setSelected] = useState<string>()
  const [leaving, setLeaving] = useState<string | null>()
  const open = useRef<OpenNote | null>(null)
  const register = useCallback((note: OpenNote | null) => {
    open.current = note
  }, [])
  const cards = useRef(new Map<string, HTMLButtonElement>())
  const found = useQuery(notesSearchQuery(scope, query), queryClient)
  const [creating, setCreating] = useState(false)
  const sending = useRef(false)
  const quickRequest = useRef<{ text: string; operation: NotesOperation } | undefined>(undefined)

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

  async function choose(id: string | undefined) {
    if (id === selected) return
    if (open.current && !(await open.current.flush())) {
      setLeaving(id ?? null)

      return
    }
    setSelected(id)
  }

  async function addQuick() {
    if (sending.current || offline) return
    const fields = quickFields(quick, category)

    if (!fields.title && !fields.body) return
    if (quickRequest.current?.text !== quick)
      quickRequest.current = {
        text: quick,
        operation: newOperation({ kind: 'note.create', id: crypto.randomUUID(), fields }),
      }
    const { operation } = quickRequest.current

    sending.current = true
    setCreating(true)
    try {
      await applyOperation(scope, operation)
    } catch (error) {
      toast.error(t('Note not created'), describe(error))

      return
    } finally {
      sending.current = false
      setCreating(false)
    }
    quickRequest.current = undefined
    setQuick('')
    void choose(operation.id)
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

  return (
    <div className="personal-area" data-personal-notes="">
      <aside
        aria-label={t('Notes')}
        className={`personal-area-list ${selected ? 'max-md:hidden' : ''}`}
      >
        <header className="flex items-start gap-2">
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
        </header>
        <form
          className="personal-area-add"
          onSubmit={(event) => {
            event.preventDefault()
            void addQuick()
          }}
        >
          <textarea
            rows={2}
            aria-label={t('Quick note')}
            placeholder={t('Write a quick note. Enter saves, Shift+Enter adds a line.')}
            value={quick}
            maxLength={MAX_BODY}
            readOnly={creating}
            aria-busy={creating}
            onChange={(event) => setQuick(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void addQuick()
              }
            }}
          />
          <button
            type="submit"
            aria-label={t('Save note')}
            title={t('Save note')}
            disabled={!quick.trim() || creating || offline}
          >
            <Plus size={16} aria-hidden />
          </button>
        </form>
        <InputGroup className="flex h-8 items-center gap-2 rounded-md border border-main bg-surface px-2.5">
          <Search className="size-3.5 text-tertiary" aria-hidden />
          <InputGroupInput
            className="text-[12.5px]"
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
          className={`personal-area-rows is-notes ${layout === 'grid' ? 'is-grid' : ''}`}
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
                <span className="w-full truncate text-[13px] font-medium">
                  {note.title || t('Untitled note')}
                </span>
                <span
                  className={`w-full text-[11.5px] text-secondary ${layout === 'grid' ? 'line-clamp-4 whitespace-pre-line [overflow-wrap:anywhere]' : 'truncate'}`}
                >
                  {note.preview || t('No text')}
                </span>
                <span className="w-full truncate text-[11px] text-tertiary">
                  {[categoryLabel('notes', note.category), when(note.updatedAt)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </button>
            </li>
          ))}
          {shown.length === 0 && (
            <li className="personal-area-empty col-span-2">
              {query
                ? found.isError
                  ? t('Search is unavailable right now.')
                  : found.isFetching
                    ? t('Searching…')
                    : t('No note has this text.')
                : t('No notes yet. Write the first one above.')}
            </li>
          )}
        </ul>
      </aside>
      <section className={`personal-area-sheet ${selected ? '' : 'max-md:hidden'}`}>
        {selected ? (
          <NoteLoader
            key={selected}
            scope={scope}
            id={selected}
            categories={categories}
            register={register}
            offline={offline}
            onGone={() => setSelected(undefined)}
            onBack={() => {
              const id = selected

              void choose(undefined).then(() => cards.current.get(id)?.focus())
            }}
          />
        ) : (
          <EmptyState
            icon={NotebookPen}
            title={t('Choose a note')}
            description={t('Pick a note to read and edit it here.')}
          />
        )}
      </section>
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
