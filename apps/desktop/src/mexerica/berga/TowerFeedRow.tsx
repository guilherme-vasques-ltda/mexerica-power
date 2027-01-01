import clsx from 'clsx'
import { ExternalLink, GitPullRequest, ListTree, MessageSquareReply } from 'lucide-react'
import { useId, useState } from 'react'

import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { api } from '../../api'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { StatusIcon } from './StatusIcon'

import type { TowerPullRequest, TowerStatus } from './contract'

/** One line of the tower's list: a Task, a Bot's work, or a request handed to several Bots. */
export type FeedRow = {
  key: string
  status: TowerStatus
  title: string
  /** Who works on it: a Bot's name, its model. */
  who?: string
  model?: string
  /** A short note beside the title, as a request's progress. */
  note?: string
  activity?: string
  /** Who asked for it, with their picture when the server has one. */
  requester?: { name: string; avatarUrl?: string }
  project?: string
  prs?: TowerPullRequest[]
  updatedAt: string
  onOpen?: () => void
  onInspect?: () => void
  onAnswer?: () => void
}

const initial = (name: string | undefined) => (name?.trim()[0] ?? '·').toUpperCase()

const PR_TONE: Record<TowerPullRequest['state'], string> = {
  open: 'border-status-success/30 text-status-success',
  merged: 'border-action-primary/30 text-action-primary',
  closed: 'border-line-subtle text-tertiary',
}

function prLabel(state: TowerPullRequest['state']) {
  if (state === 'merged') return t('Merged')
  if (state === 'closed') return t('Closed')

  return t('Open|state')
}

/** Who asked, by picture or initial; without a requester, the Bot's initial. */
function Face({ row }: { row: FeedRow }) {
  const name = row.requester?.name ?? row.who
  const className = 'size-5 shrink-0 rounded-full'
  const photo = row.requester?.avatarUrl
  const [failedPhoto, setFailedPhoto] = useState<string>()

  if (photo && photo !== failedPhoto)
    return (
      <img
        data-public-media=""
        src={photo}
        alt=""
        title={row.requester?.name}
        className={`${className} object-cover`}
        onError={() => setFailedPhoto(photo)}
      />
    )

  return (
    <span
      aria-hidden
      title={row.requester?.name}
      className={`${className} flex items-center justify-center bg-surface-muted text-[10px] font-semibold text-secondary`}
    >
      {initial(name)}
    </span>
  )
}

function Chip({ children }: { children: string }) {
  return (
    <span className="max-w-32 shrink-0 truncate rounded-md border border-line-subtle px-1.5 py-px text-[11px] text-secondary">
      {children}
    </span>
  )
}

export function TowerFeedRow({ row }: { row: FeedRow }) {
  const activityId = useId()

  return (
    <li
      data-feed-row={row.key}
      className={clsx(
        'group relative flex min-h-9 items-center gap-x-2 rounded-lg px-2 py-1 hover:bg-state-hover',
        row.activity && 'flex-wrap',
      )}
    >
      <Face row={row} />
      <StatusIcon status={row.status} labelled />
      <button
        type="button"
        onClick={row.onOpen}
        disabled={!row.onOpen}
        aria-describedby={row.activity ? activityId : undefined}
        className="min-w-0 flex-1 truncate text-start text-[13px] text-primary disabled:cursor-default"
      >
        {row.title}
      </button>
      {row.onInspect && (
        <IconButton
          size="sm"
          label={t('View details')}
          icon={<ListTree aria-hidden />}
          onClick={row.onInspect}
        />
      )}
      {row.note && <Chip>{row.note}</Chip>}
      {row.prs?.map((pr) => (
        <button
          key={pr.url}
          type="button"
          data-feed-pr={pr.state}
          title={pr.repo ? `${pr.repo}#${String(pr.number)}` : `#${String(pr.number)}`}
          onClick={() => void api.appOpenExternal(pr.url)}
          className={clsx(
            'flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-px text-[11px]',
            PR_TONE[pr.state],
          )}
        >
          <GitPullRequest aria-hidden className="size-3" />#{pr.number} {prLabel(pr.state)}
        </button>
      ))}
      {row.project && <Chip>{row.project}</Chip>}
      {row.who && <Chip>{row.model ? `${row.who} · ${row.model}` : row.who}</Chip>}
      <span className="w-16 shrink-0 text-right text-[11px] tabular-nums text-tertiary group-hover:invisible">
        {relativeTimeFromNow(row.updatedAt)}
      </span>
      {row.activity && (
        <span
          id={activityId}
          className="ms-12 mt-0.5 min-w-0 grow basis-full break-words text-[12px] tabular-nums text-secondary"
        >
          {row.activity}
        </span>
      )}
      <span
        className={clsx(
          'absolute right-2 hidden items-center gap-0.5 rounded-md bg-surface-raised group-focus-within:flex group-hover:flex',
        )}
      >
        {row.onAnswer && (
          <IconButton
            size="sm"
            label={t('Reply')}
            icon={<MessageSquareReply aria-hidden />}
            onClick={row.onAnswer}
          />
        )}
        {row.onOpen && (
          <IconButton
            size="sm"
            label={t('Open')}
            icon={<ExternalLink aria-hidden />}
            onClick={row.onOpen}
          />
        )}
      </span>
    </li>
  )
}
