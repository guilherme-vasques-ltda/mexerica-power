import { useMutation, useQuery } from '@tanstack/react-query'
import { LayoutGrid, List, NotebookPen, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { EmptyState } from '../../components/EmptyState'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { apply, describe, when } from './actions'
import { denied, notesCapabilityQuery, notesKeys, notesListQuery, notesSearchQuery } from './client'
import { MAX_BODY } from './contract'
import { NoteLoader } from './NoteEditor'
import { quickFields } from './saver'

import type { NoteFields, NotesScope, NoteSummary } from './contract'

type Props = { scope: NotesScope }

export function PersonalNotesPage({ scope }: Props) {
  return <ScopedNotes key={JSON.stringify(notesKeys.all(scope))} scope={scope} />
}

function ScopedNotes({ scope }: Props) {
  const access = useQuery(notesCapabilityQuery(scope), queryClient)
  const list = useQuery({ ...notesListQuery(scope), enabled: access.data != null }, queryClient)

  if (access.isPending || (access.data && list.isPending))
    return (
      <p role="status" className="p-6 text-[13px] text-secondary">
        {t('Loading notes…')}
      </p>
    )
  if (!access.data || denied(list.error))
    return (
      <EmptyState
        icon={NotebookPen}
        title={t('Notes')}
        description={t('Notes is not available for this account in this team.')}
      />
    )
  if (!list.data)
    return (
      <EmptyState
        icon={NotebookPen}
        title={t('Notes')}
        description={t('Could not load your notes. Check your connection.')}
        primaryAction={{ label: t('Try again'), onClick: () => void list.refetch() }}
      />
    )

  return <NotesContent scope={scope} notes={list.data} teamName={access.data.teamName} />
}

function NotesContent({
  scope,
  notes,
  teamName,
}: Props & { notes: NoteSummary[]; teamName?: string }) {
  const [quick, setQuick] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [layout, setLayout] = useState<'list' | 'grid'>('list')
  const [selected, setSelected] = useState<string>()
  const [leaving, setLeaving] = useState<string | null>()
  const flush = useRef<(() => Promise<boolean>) | null>(null)
  const register = useCallback((callback: (() => Promise<boolean>) | null) => {
    flush.current = callback
  }, [])
  const cards = useRef(new Map<string, HTMLButtonElement>())
  const found = useQuery(notesSearchQuery(scope, query), queryClient)
  const create = useMutation(
    {
      mutationFn: (fields: NoteFields) =>
        apply(scope, { kind: 'note.create', id: crypto.randomUUID(), fields }),
    },
    queryClient,
  )

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250)

    return () => window.clearTimeout(timer)
  }, [search])

  const categories = useMemo(
    () =>
      [...new Set(notes.map((note) => note.category).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, locale),
      ),
    [notes],
  )
  const source = query ? (found.data ?? []) : notes
  const shown = category ? source.filter((note) => note.category === category) : source

  async function choose(id: string | undefined) {
    if (id === selected) return
    if (flush.current && !(await flush.current())) {
      setLeaving(id ?? null)

      return
    }
    setSelected(id)
  }

  async function addQuick() {
    const fields = quickFields(quick, category)

    if (!fields.title && !fields.body) return
    const id = crypto.randomUUID()

    try {
      await apply(scope, { kind: 'note.create', id, fields })
      setQuick('')
      void choose(id)
    } catch (error) {
      toast.error(t('Note not created'), describe(error))
    }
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
    <div className="flex h-full min-h-0 text-main" data-personal-notes="">
      <aside
        aria-label={t('Notes')}
        className={`flex w-[360px] shrink-0 flex-col gap-3 border-r border-main p-4 max-md:w-full max-md:border-r-0 ${selected ? 'max-md:hidden' : ''}`}
      >
        <header className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-[18px] font-semibold">{t('Notes')}</h1>
            <p className="text-[12px] text-tertiary">
              {teamName ? t('Private · {team}', { team: teamName }) : t('Private in this team')}
            </p>
          </div>
          <IconButton
            label={layout === 'list' ? t('Show as cards') : t('Show as list')}
            icon={layout === 'list' ? <LayoutGrid aria-hidden /> : <List aria-hidden />}
            onClick={() => setLayout(layout === 'list' ? 'grid' : 'list')}
          />
        </header>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void addQuick()
          }}
        >
          <textarea
            className={`${fieldClass} min-h-16 py-2`}
            aria-label={t('Quick note')}
            placeholder={t('Write a quick note. Enter saves, Shift+Enter adds a line.')}
            value={quick}
            maxLength={MAX_BODY}
            disabled={create.isPending}
            onChange={(event) => setQuick(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void addQuick()
              }
            }}
          />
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
        {categories.length > 0 && (
          <div className="flex flex-wrap gap-1" role="group" aria-label={t('Categories')}>
            {['', ...categories].map((name) => (
              <Button
                key={name || 'all'}
                size="xs"
                variant={category === name ? 'secondary' : 'ghost'}
                aria-pressed={category === name}
                onClick={() => setCategory(name)}
              >
                {name || t('All|notes')}
              </Button>
            ))}
          </div>
        )}
        <ul
          aria-label={query ? t('Search results') : t('Notes')}
          aria-busy={query ? found.isFetching : undefined}
          className={`-mx-1 min-h-0 flex-1 overflow-y-auto ${layout === 'grid' ? 'grid auto-rows-min grid-cols-2 gap-2 px-1' : ''}`}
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
                className={`flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus aria-[current=true]:bg-state-selected ${layout === 'grid' ? 'h-32 border border-main p-2' : ''}`}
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
                  {[note.category, when(note.updatedAt)].filter(Boolean).join(' · ')}
                </span>
              </button>
            </li>
          ))}
          {shown.length === 0 && (
            <li className="col-span-2 px-2 py-3 text-[12.5px] text-tertiary">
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
      <section className={`min-w-0 flex-1 overflow-y-auto ${selected ? '' : 'max-md:hidden'}`}>
        {selected ? (
          <NoteLoader
            key={selected}
            scope={scope}
            id={selected}
            register={register}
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
          flush.current = null
          setSelected(leaving ?? undefined)
        }}
        onClose={() => setLeaving(undefined)}
      />
    </div>
  )
}
