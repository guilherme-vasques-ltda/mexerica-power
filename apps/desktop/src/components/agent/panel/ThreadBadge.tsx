// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ChevronRight } from 'lucide-react'

import { t } from '../../../i18n'
import { AgentExchangeButton } from '../../../mexerica/agent-exchanges/AgentExchangeButton'
import { STATUSES } from '../../../mexerica/work-tree/workStatusView'
import { AgentAvatar } from '../AgentAvatar'
import { ChatLink } from '../MessageResponse'

import {
  knownThreadTitle,
  rememberThreadTitle,
  threadBadgeInfo,
  threadRuntimeName,
} from './threadBadges'
import { useThreadStatus } from './useThreadStatus'

import type { OpenLink } from './LocalUrlChip'
import type { ToolPart } from './parts'
import type { ThreadBadgeInfo } from './threadBadges'
import type { ThreadStatus } from './useThreadStatus'

const BADGE =
  'group/thread inline-flex max-w-full items-center gap-2 rounded-lg border border-line-control bg-surface-muted px-2 py-1.5 text-[13px] text-main no-underline transition-colors duration-150 motion-reduce:transition-none'
const LINKED =
  'hover:border-line-control hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-focus'

function StatusLabel({ status, pending }: { status: ThreadStatus; pending: boolean }) {
  const shown = pending ? 'running' : status

  if (shown === 'loading')
    return <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-line-control" />
  if (shown === 'unavailable')
    return <span className="shrink-0 text-[12px] text-tertiary">{t('Unavailable')}</span>
  const { Icon, tone, label } = STATUSES[shown]

  return (
    <span className={clsx('inline-flex shrink-0 items-center gap-1 text-[12px]', tone)}>
      <Icon
        aria-hidden
        strokeWidth={2.25}
        className={clsx('size-3', shown === 'running' && 'animate-spin motion-reduce:animate-none')}
      />
      {pending ? t('Starting') : label()}
    </span>
  )
}

/** The model and effort it was started on, and the computer and agent it runs on. */
function ThreadTags({ info, runtime }: { info: ThreadBadgeInfo; runtime: string | null }) {
  return (
    <>
      {info.model && (
        <span className="truncate font-mono" title={info.modelReason ?? undefined}>
          {info.model}
        </span>
      )}
      {info.effort && <span className="shrink-0">{info.effort}</span>}
      {runtime && (
        <span className="truncate" title={runtime}>
          {runtime}
        </span>
      )}
    </>
  )
}

// A thread this viewer cannot read has nothing to open.
function threadHref(teamId: string | undefined, threadId: string | null, status: ThreadStatus) {
  return teamId && threadId && status !== 'unavailable'
    ? `/teams/${teamId}/agent/${threadId}`
    : null
}

/** A thread the agent started or messaged: its title, whether it is working, one click to open. */
export function ThreadBadge({
  part,
  teamId,
  onOpen,
}: {
  part: ToolPart
  teamId?: string
  onOpen?: OpenLink
}) {
  const info = threadBadgeInfo(part)
  const { title, status, provider, runtimeLabel } = useThreadStatus(info?.threadId ?? null, teamId)

  if (!info) return null
  rememberThreadTitle(info.threadId, title ?? info.title)
  const known = title ?? info.title ?? knownThreadTitle(info.threadId)
  const name = known ?? (status === 'unavailable' ? t('Task unavailable') : t('Task'))
  const verb = info.verb === 'started' ? t('Started') : t('Messaged')
  const href = threadHref(teamId, info.threadId, status)
  const body = (
    <>
      <AgentAvatar agentId={info.threadId ?? ''} provider={info.agentRuntime ?? provider} />
      <span className="min-w-0 max-w-[64ch]">
        <span className="block truncate font-medium leading-5" title={name}>
          {name}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 text-[12px] leading-4 text-tertiary">
          <span>{verb}</span>
          <ThreadTags
            info={info}
            runtime={
              info.runtimeLabel || info.agentRuntime
                ? threadRuntimeName(info.agentRuntime ?? undefined, info.runtimeLabel ?? undefined)
                : threadRuntimeName(provider, runtimeLabel)
            }
          />
          {(known !== null || status !== 'unavailable') && (
            <StatusLabel status={status} pending={info.pending} />
          )}
        </span>
      </span>
    </>
  )

  return (
    <div className="t-chat-card-in flex min-w-0 items-center gap-1">
      {href ? (
        <ChatLink
          link={href}
          onLinkClick={onOpen}
          className={clsx(BADGE, LINKED)}
          title={t('Open “{name}”', { name })}
        >
          {body}
          <ChevronRight
            aria-hidden
            className="-ml-1 size-3.5 shrink-0 text-tertiary opacity-0 transition-opacity duration-150 group-hover/thread:opacity-100 group-focus-visible/thread:opacity-100 motion-reduce:transition-none"
          />
        </ChatLink>
      ) : (
        <span className={BADGE} aria-busy={info.pending}>
          {body}
        </span>
      )}
      {info.threadId && !info.pending && (
        <AgentExchangeButton peerId={info.threadId} onOpenLink={onOpen} />
      )}
    </div>
  )
}
