// One change of an update: its reason and, when opened, the old and new text.
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { Fragment } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import { diffText } from './diff'
import { wikiVersionQuery } from './queries'

import type { WikiChange } from '../../../../shared/mexerica/project-wiki.ts'
import type { DiffPart } from './diff'

function Parts({ parts, kind }: { parts: DiffPart[]; kind: 'before' | 'after' }) {
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 && ' '}
          {!part.changed ? (
            part.text
          ) : kind === 'before' ? (
            <del className="rounded-[2px] bg-status-danger/10 text-secondary decoration-status-danger box-decoration-clone">
              {part.text}
            </del>
          ) : (
            <ins className="rounded-[2px] bg-status-success/10 no-underline box-decoration-clone">
              {part.text}
            </ins>
          )}
        </Fragment>
      ))}
    </>
  )
}

export function WikiChangeRow({
  teamId,
  userId,
  projectId,
  revision,
  change,
  open,
  onToggle,
  onOpenPage,
}: {
  teamId: string
  userId: string
  projectId: string
  revision: number
  change: WikiChange
  open: boolean
  onToggle: () => void
  onOpenPage: (pageId: string) => void
}) {
  const detail = useQuery(wikiVersionQuery(teamId, userId, projectId, revision, open), queryClient)
  const full = detail.data?.changes.find((item) => item.id === change.id)
  const lines = full ? diffText(full.before, full.after) : undefined

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="mt-1.5 flex w-[calc(100%+16px)] -mx-2 items-center gap-2 rounded-lg px-2 py-[7px] text-start text-[13px] outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        <ChevronRight
          aria-hidden
          className={`size-4 shrink-0 text-tertiary transition-transform duration-150 motion-reduce:transition-none ${
            open ? 'rotate-90' : 'rtl:rotate-180'
          }`}
        />
        <span className="min-w-0 flex-1">
          {change.reason ?? change.title}
          <small className="block text-[12.5px] text-secondary">
            {change.title}
            {change.heading ? ` · ${change.heading}` : ''}
          </small>
        </span>
      </button>
      {open && (
        <div className="my-1 ms-6 text-[13px] leading-[1.6]">
          {detail.isPending && <p className="text-[12.5px] text-secondary">{t('Loading…')}</p>}
          {detail.isError && (
            <div>
              <p className="text-[12.5px] text-secondary">{t('Could not load this change.')}</p>
              <Button size="xs" variant="secondary" onClick={() => void detail.refetch()}>
                {t('Try again')}
              </Button>
            </div>
          )}
          {detail.isSuccess && lines && (
            <>
              {lines.before && (
                <p className="my-1.5 rounded-lg bg-surface-panel px-3 py-2">
                  <b className="block text-[12px] font-semibold text-secondary">{t('Before')}</b>
                  <Parts parts={lines.before} kind="before" />
                </p>
              )}
              {lines.after && (
                <p className="my-1.5 rounded-lg bg-surface-panel px-3 py-2">
                  <b className="block text-[12px] font-semibold text-secondary">{t('Now')}</b>
                  <Parts parts={lines.after} kind="after" />
                </p>
              )}
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => onOpenPage(change.page)}>
                  {t('Open page')}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
