import { ConfirmDialog } from '../../components/ConfirmDialog'
import { openInApp } from '../../app/workspace/openInApp'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { dispatchMessageSearchReveal } from '../search/useSearchMessageReveal'
import { listNotes } from './client'
import { toast } from '../../components/ui/toast'
import { Archive, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { ReferenceSummary } from '../wiki/References'
import { reverseLinks, matches, needsReview } from '../wiki/links'
import type { ProjectNote, NoteDraft } from './contract'

import { asItem } from './note-item'
export function NoteList({
  teamId,
  projectId,
  notes,
  wiki,
  active,
  busy,
  edit,
  drop,
  confirm,
}: {
  teamId: string
  projectId: string
  notes: ProjectNote[]
  wiki: boolean
  active: boolean
  busy: boolean
  edit: (note: ProjectNote) => void
  drop: (note: ProjectNote, purge: boolean) => void
  confirm: (note: ProjectNote, refs: NoteDraft['references']) => void
}) {
  async function openSource(node: HTMLElement, note: ProjectNote) {
    const active = await listNotes(teamId, projectId, 'active').catch(() => [])
    const source = active.find((n) => n.id === note.id && n.version === note.version)?.source

    if (!node.isConnected) return
    if (!source) return toast.error(t('Selection unavailable. Select the original again.'))
    dispatchMessageSearchReveal({ ...source, conversationKind: 'agent' })
    openInApp(
      pageLocationForNavigation(
        emptyNavigation({ kind: 'team', teamId }, 'team.agent', {
          agentSessionId: source.sessionId,
        }),
      ).href,
    )
  }
  const [removal, ask] = useState<{ id: string; version: number; purge: boolean }>()
  const target =
    removal && removal.purge !== active && !busy
      ? notes.find((n) => n.id === removal.id && n.version === removal.version && n.canManage)
      : undefined
  const label = active ? t('Forget') : t('Delete forever')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const items = notes.map(asItem)
  const backlinks = reverseLinks(items)
  const shown = wiki
    ? notes.filter(
        (note, i) =>
          matches(note.text, search) &&
          (filter === 'all' ||
            filter === note.kind ||
            (filter === 'review' && needsReview(items[i]!, items))),
      )
    : notes
  const reset = () => {
    setSearch('')
    setFilter('all')
  }

  return (
    <>
      {wiki && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            className={fieldClass + ' h-8 min-w-0 flex-1'}
            type="search"
            aria-label={t('Search notes')}
            placeholder={t('Search notes')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <AppSelect
            size="sm"
            ariaLabel={t('Show')}
            value={filter}
            onValueChange={setFilter}
            options={[
              { value: 'all', label: t('All') },
              { value: 'note', label: t('Notes') },
              { value: 'decision', label: t('Decisions') },
              { value: 'review', label: t('Needs review') },
            ]}
          />
          {(search || filter !== 'all') && (
            <Button variant="ghost" size="xs" onClick={reset}>
              {t('Clear search')}
            </Button>
          )}
        </div>
      )}
      {wiki && !!notes.length && !shown.length && <p role="status">{t('No results')}</p>}
      {shown.map((note) => (
        <div
          key={note.id}
          className="flex items-start gap-2 rounded-lg bg-surface-sunken px-2.5 py-1.5"
        >
          <span className="mt-0.5 shrink-0 text-[11px] uppercase text-tertiary">
            {note.kind === 'decision' ? t('Decision') : t('Note')}
          </span>
          <div className="min-w-0 flex-1 break-words text-[12px]">
            <span id={`note-${note.id}`} className="whitespace-pre-wrap">
              {note.text}
            </span>
            {wiki && note.source && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={(event) => {
                  void openSource(event.currentTarget, note)
                }}
              >
                {t('Open source conversation')} · {note.source.edited ? t('Edited') : t('Quote')}
              </Button>
            )}
            {wiki && (
              <ReferenceSummary
                source={asItem(note)}
                items={items}
                back={backlinks.get(note.id) ?? []}
                confirm={
                  note.canManage && !note.structured && !busy
                    ? (refs) => confirm(note, refs)
                    : undefined
                }
              />
            )}
          </div>
          {note.canManage && active && (
            <>
              {!note.structured && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('Edit')}
                  aria-describedby={`note-${note.id}`}
                  disabled={busy}
                  onClick={() => edit(note)}
                >
                  <Pencil className="size-3.5" />
                </Button>
              )}
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t('Forget')}
                aria-describedby={`note-${note.id}`}
                disabled={busy}
                onClick={() => ask({ id: note.id, version: note.version, purge: false })}
              >
                <Archive className="size-3.5" />
              </Button>
            </>
          )}
          {note.canManage && !active && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('Delete forever')}
              aria-describedby={`note-${note.id}`}
              disabled={busy}
              onClick={() => ask({ id: note.id, version: note.version, purge: true })}
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      ))}
      {target && (
        <ConfirmDialog
          open
          destructive
          title={label}
          description={<span className="whitespace-pre-wrap break-words">{target.text}</span>}
          confirmLabel={label}
          onClose={() => ask(undefined)}
          onConfirm={() => {
            ask(undefined)
            drop(target, !active)
          }}
        />
      )}
    </>
  )
}
