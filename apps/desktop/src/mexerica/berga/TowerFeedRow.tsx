import clsx from 'clsx'
import { ExternalLink, MessageSquareReply } from 'lucide-react'

import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { StatusIcon } from './StatusIcon'

import type { TowerStatus } from './contract'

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
  updatedAt: string
  onOpen?: () => void
  onAnswer?: () => void
}

const initial = (name: string | undefined) => (name?.trim()[0] ?? '·').toUpperCase()

function Chip({ children }: { children: string }) {
  return (
    <span className="max-w-32 shrink-0 truncate rounded-md border border-line-subtle px-1.5 py-px text-[11px] text-secondary">
      {children}
    </span>
  )
}

export function TowerFeedRow({ row }: { row: FeedRow }) {
  return (
    <li
      data-feed-row={row.key}
      className="group relative flex h-9 items-center gap-2 rounded-lg px-2 hover:bg-state-hover"
    >
      <span
        aria-hidden
        className="flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-muted text-[10px] font-semibold text-secondary"
      >
        {initial(row.who)}
      </span>
      <StatusIcon status={row.status} labelled />
      <button
        type="button"
        onClick={row.onOpen}
        disabled={!row.onOpen}
        className="min-w-0 flex-1 truncate text-left text-[13px] text-primary disabled:cursor-default"
      >
        {row.title}
      </button>
      {row.note && <Chip>{row.note}</Chip>}
      {row.who && <Chip>{row.model ? `${row.who} · ${row.model}` : row.who}</Chip>}
      <span className="w-16 shrink-0 text-right text-[11px] tabular-nums text-tertiary group-hover:invisible">
        {relativeTimeFromNow(row.updatedAt)}
      </span>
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
