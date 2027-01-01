// Where this issue is: the way back, its parents, how Linear is and the ones next to it.
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  ExternalLink,
  LoaderCircle,
  Pause,
} from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'
import { useBoard } from '../context'
import { IssueStateMark } from '../parts'

import type { Issue, IssueRef } from '../../../../shared/mexerica/project-issues/model'

export type Place = { position: number; total: number; previous?: string; next?: string }

function Sync({ issueId, writes }: { issueId: string; writes: boolean }) {
  const { tasks, saving, retry } = useBoard()
  const onIssue = tasks.get(issueId) ?? []
  const failed = onIssue.find((task) => task.sync === 'failed')
  const busy = saving.has(issueId) || onIssue.some((task) => task.sync === 'pending')

  return (
    <span
      role="status"
      className={`flex min-w-0 items-center gap-1.5 text-[12.5px] ${failed ? 'font-semibold text-status-danger' : 'text-secondary'}`}
    >
      {failed ? (
        <CircleAlert className="h-4 w-4 shrink-0" aria-hidden />
      ) : busy ? (
        <LoaderCircle
          className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
          aria-hidden
        />
      ) : writes ? (
        <Check className="h-4 w-4 shrink-0" aria-hidden />
      ) : (
        <Pause className="h-4 w-4 shrink-0" aria-hidden />
      )}
      <span className="truncate">
        {failed
          ? t('Could not update')
          : busy
            ? t('Updating Linear…')
            : writes
              ? t('Same as Linear')
              : t('The Agent does not write to Linear for you')}
      </span>
      {failed?.own && (
        <Button variant="ghost" size="xs" onClick={() => retry(failed.sessionId)}>
          {t('Try again')}
        </Button>
      )}
    </span>
  )
}

export function PageHeader({
  issue,
  ancestors,
  place,
  writes,
  sub,
  backTo,
  onBack,
  onGo,
  onOpen,
}: {
  issue?: Issue
  ancestors: IssueRef[]
  place?: Place
  writes: boolean
  /** The neighbours are sub-issues of the same parent. */
  sub: boolean
  /** The issue the way back returns to; none for the list. */
  backTo?: string
  onBack: () => void
  onGo: (issueId: string) => void
  onOpen: (issueId: string) => void
}) {
  return (
    <header className="flex min-h-[52px] shrink-0 items-center gap-1.5 border-b border-line-control pe-3.5 ps-2.5">
      <IconButton
        label={backTo ? t('Back to {id}', { id: backTo }) : t('Back to the issues')}
        icon={<ArrowLeft className="rtl:rotate-180" aria-hidden />}
        onClick={onBack}
      />
      <nav aria-label={t('Path')} className="flex min-w-0 items-center gap-1 text-[13px]">
        {ancestors.length ? (
          ancestors.map((each) => (
            <span key={each.id} className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onOpen(each.id)}
                className="flex max-w-[260px] min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-secondary outline-none hover:bg-state-hover hover:text-primary focus-visible:ring-1 focus-visible:ring-line-focus"
              >
                <IssueStateMark issue={each} />
                <span className="truncate" dir="auto">
                  {each.identifier} {each.title}
                </span>
              </button>
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0 text-tertiary rtl:rotate-180"
                aria-hidden
              />
            </span>
          ))
        ) : (
          <>
            <span className="text-secondary">{t('Issues')}</span>
            <ChevronRight
              className="h-3.5 w-3.5 shrink-0 text-tertiary rtl:rotate-180"
              aria-hidden
            />
          </>
        )}
        {issue && (
          <b className="whitespace-nowrap font-semibold text-main" dir="ltr">
            {issue.identifier}
          </b>
        )}
      </nav>
      <span className="flex-1" />
      {issue && <Sync issueId={issue.id} writes={writes} />}
      {place && (
        <>
          <span className="ms-2 whitespace-nowrap text-[12.5px] text-tertiary">
            {t('{done} of {total}', { done: place.position, total: place.total })}
          </span>
          <IconButton
            label={sub ? t('Previous sub-issue') : t('Previous issue')}
            shortcut="k"
            icon={<ChevronUp aria-hidden />}
            disabled={!place.previous}
            onClick={() => place.previous && onGo(place.previous)}
          />
          <IconButton
            label={sub ? t('Next sub-issue') : t('Next issue')}
            shortcut="j"
            icon={<ChevronDown aria-hidden />}
            disabled={!place.next}
            onClick={() => place.next && onGo(place.next)}
          />
        </>
      )}
      {issue && (
        <IconButton
          label={t('Open in Linear')}
          icon={<ExternalLink aria-hidden />}
          onClick={() => window.open(issue.url, '_blank', 'noopener,noreferrer')}
        />
      )}
    </header>
  )
}
