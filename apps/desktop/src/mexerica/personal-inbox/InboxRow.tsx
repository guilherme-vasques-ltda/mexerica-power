import { AlarmClock, Bell, BellOff, Mail, MailOpen, X } from 'lucide-react'
import { useId } from 'react'

import { INBOX_SOURCE_NAMES } from '../../../shared/mexerica/personal-inbox'
import { CloudLogo } from '../../components/CloudLogo'
import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { SnoozeMenu } from '../../views/inbox/SnoozeMenu'

import { dueText, reasonText } from './copy'
import { ItemDetail } from './ItemDetail'

import type { InboxItem } from '../../../shared/mexerica/personal-inbox'

export function InboxRow({
  teamId,
  item,
  account,
  open,
  onToggle,
  onRead,
  onSnooze,
  onDismiss,
  onFollow,
}: {
  teamId: string
  item: InboxItem
  /** Named only when there is more than one account to tell apart. */
  account?: string
  open: boolean
  onToggle: () => void
  onRead: (read: boolean) => void
  onSnooze: (until: Date) => void
  onDismiss: () => void
  onFollow: () => void
}) {
  const detailId = useId()
  const facts = [
    ...item.reasons.map(reasonText),
    item.place,
    item.person,
    account,
    item.due && dueText(item.due, locale),
    relativeTimeFromNow(item.at),
  ].filter(Boolean)
  const about = { title: item.title }

  return (
    <li>
      <div className="flex items-start gap-1">
        <button
          type="button"
          data-inbox-row
          aria-expanded={open}
          aria-controls={open ? detailId : undefined}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-start gap-2.5 rounded-lg px-4 py-2.5 text-start text-[15px] outline-none motion-safe:transition-colors hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus"
        >
          <span className="mt-0.5 shrink-0">
            <CloudLogo provider={item.source} size={18} />
            <span className="sr-only">{INBOX_SOURCE_NAMES[item.source]}</span>
          </span>
          <span className="min-w-0 flex-1">
            <span
              className={`block truncate ${item.read ? 'text-secondary' : 'font-semibold text-main'}`}
            >
              {!item.read && <span className="sr-only">{t('Unread')} </span>}
              {item.title}
            </span>
            <span className="block truncate text-[13px] text-secondary">{facts.join(' · ')}</span>
          </span>
          {!item.read && (
            <span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-status-attention" />
          )}
        </button>
        <span className="flex shrink-0 items-center gap-0.5 py-2.5 pe-2">
          {item.following !== undefined && (
            <Button
              size="xs"
              variant="ghost"
              title={item.following ? t('Unfollow thread') : t('Follow thread')}
              aria-label={
                item.following ? t('Stop following {title}', about) : t('Follow {title}', about)
              }
              onClick={onFollow}
            >
              {item.following ? (
                <BellOff aria-hidden className="size-3.5" />
              ) : (
                <Bell aria-hidden className="size-3.5" />
              )}
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            aria-label={
              item.read ? t('Mark {title} as unread', about) : t('Mark {title} as read', about)
            }
            onClick={() => onRead(!item.read)}
          >
            {item.read ? (
              <Mail aria-hidden className="size-3.5" />
            ) : (
              <MailOpen aria-hidden className="size-3.5" />
            )}
          </Button>
          <SnoozeMenu
            onSnooze={onSnooze}
            trigger={
              <Button size="xs" variant="ghost" aria-label={t('Snooze {title}', about)}>
                <AlarmClock aria-hidden className="size-3.5" />
              </Button>
            }
          />
          <Button
            size="xs"
            variant="ghost"
            aria-label={t('Dismiss {title}', about)}
            onClick={onDismiss}
          >
            <X aria-hidden className="size-3.5" />
          </Button>
        </span>
      </div>
      {open && (
        <div id={detailId}>
          <ItemDetail teamId={teamId} item={item} />
        </div>
      )}
    </li>
  )
}
