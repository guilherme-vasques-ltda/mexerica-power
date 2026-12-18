import { Collapsible } from '@base-ui/react/collapsible'
import {
  ChevronRight as ChevronRightIcon,
  FolderOpen,
  Globe,
  KeyRound,
  MousePointerClick,
  SquareTerminal,
} from 'lucide-react'

import { StatusBadge } from '../../components/StatusBadge'
import { UiIcon } from '../../components/ui/ui-icon'
import { t } from '../../i18n'
import { formatActivityTime, formatDuration } from '../../views/settings/deviceActivity'

import { activitySentence, activityStatus, requesterLabel } from './activityText'

import type { DeviceExecAuditEntry } from '../../api'
import type { ActivityKind } from './activityText'
import type { LucideIcon } from 'lucide-react'

const ICONS: Record<ActivityKind, LucideIcon> = {
  browser: Globe,
  computer: MousePointerClick,
  vault: KeyRound,
  files: FolderOpen,
  terminal: SquareTerminal,
}

/** One action on this computer as a sentence; the recorded command waits behind a toggle. */
export function ActivityRow({
  entry,
  botName,
  askedByYou,
  canOpenConversation,
  onOpenConversation,
}: {
  entry: DeviceExecAuditEntry
  botName?: string | null
  askedByYou: boolean
  canOpenConversation: boolean
  onOpenConversation?: (sessionId: string) => void
}) {
  const sentence = activitySentence(entry, botName)
  const status = activityStatus(entry)
  const title = entry.conversationTitle ?? t('Untitled task')

  return (
    <div className="flex gap-3 border-t border-line-control/60 bg-surface px-4 py-3 first:border-t-0">
      <UiIcon
        size={16}
        icon={ICONS[sentence.kind]}
        aria-hidden
        className="mt-0.5 h-4 w-4 flex-shrink-0 text-tertiary"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 text-[13px] text-main">{sentence.text}</p>
          <span className="flex-shrink-0 whitespace-nowrap text-[12px] font-medium">
            <StatusBadge status={status.label} tone={status.tone} />
          </span>
        </div>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 text-[12px] text-tertiary">
          <span title={new Date(entry.requestedAt).toLocaleString()}>
            {formatActivityTime(entry.requestedAt)}
          </span>
          <span aria-hidden>·</span>
          <span>
            {t('Asked by {requester}', {
              requester: requesterLabel(entry.origin, askedByYou),
            })}
          </span>
          <span aria-hidden>·</span>
          {canOpenConversation && onOpenConversation ? (
            <button
              type="button"
              onClick={() => onOpenConversation(entry.sessionId)}
              className="min-w-0 truncate text-secondary hover:text-main hover:underline"
            >
              {title}
            </button>
          ) : (
            <span className="min-w-0 truncate">{title}</span>
          )}
        </div>
        <Collapsible.Root className="mt-1">
          <Collapsible.Trigger className="group flex items-center gap-1 text-[12px] text-tertiary hover:text-secondary">
            <UiIcon
              size={14}
              icon={ChevronRightIcon}
              aria-hidden
              className="h-3.5 w-3.5 flex-shrink-0 transition-transform group-data-[panel-open]:rotate-90 motion-reduce:transition-none"
            />
            {t('Show technical details')}
          </Collapsible.Trigger>
          <Collapsible.Panel className="t-acc-collapsible">
            <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-md bg-surface-sunken px-2.5 py-2 font-mono text-[12px] text-secondary">
              {entry.command}
            </pre>
            <p className="mt-1 text-[12px] tabular-nums text-tertiary">
              {[
                entry.durationMs !== null &&
                  t('Took {time}', { time: formatDuration(entry.durationMs) }),
                entry.exitCode !== null && t('Exit code {code}', { code: String(entry.exitCode) }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </Collapsible.Panel>
        </Collapsible.Root>
      </div>
    </div>
  )
}
