import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { noticeText, sourcesText } from './copy'
import { InboxRow } from './InboxRow'
import {
  useAckGap,
  useInboxFollow,
  useInboxMark,
  useInboxReturn,
  usePersonalInbox,
  useStartInbox,
} from './queries'
import { needsNotice, shownItems } from './view'

import type { InboxItem, InboxMark } from '../../../shared/mexerica/personal-inbox'
import type { KeyboardEvent } from 'react'

/** ↑ and ↓ walk the rows, and do not reach the question below them. */
function walk(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-inbox-row]')]
  const at = rows.indexOf(event.target as HTMLElement)

  if (at < 0) return
  event.preventDefault()
  rows[at + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
}

/** The person's own Slack and Asana in the Inbox: a line per account in trouble, a row per item. */
export function PersonalInbox({ teamId }: { teamId: string }) {
  const read = usePersonalInbox(teamId)
  const mark = useInboxMark(teamId)
  const follow = useInboxFollow(teamId)
  const ack = useAckGap(teamId)
  const start = useStartInbox(teamId)
  const [open, setOpen] = useState<string>()
  // The row leaving the list, and where the focus goes once it has: a row, or the title.
  const [leaving, setLeaving] = useState<{ gone: string; to?: string }>()
  // The title holds the focus after the last row left, so the section stays while it does.
  const [atTitle, setAtTitle] = useState(false)
  const section = useRef<HTMLElement>(null)
  const title = useRef<HTMLDivElement>(null)

  useInboxReturn(teamId)
  const accounts = read.data?.accounts ?? []
  const items = shownItems(read.data)
  const notices = accounts.filter(needsNotice)
  const sources = sourcesText(read.data)
  const gone = leaving && !items.some((item) => item.key === leaving.gone)

  useEffect(() => {
    if (!gone) return
    // A frame later, after a menu that is closing has put the focus where it wants.
    const frame = requestAnimationFrame(() => {
      const rows = section.current?.querySelectorAll<HTMLElement>('[data-inbox-row]')
      const at = items.findIndex((item) => item.key === leaving.to)

      ;(rows?.[at] ?? title.current)?.focus()
      setLeaving(undefined)
    })

    return () => cancelAnimationFrame(frame)
  })

  const empty = !read.isError && notices.length === 0 && items.length === 0

  if (empty && !leaving && !atTitle) return null

  const send = (item: InboxItem, action: InboxMark['action'], until?: Date) =>
    mark.mutate({
      accountId: item.accountId,
      key: item.key,
      version: item.version,
      action,
      ...(until && { until: until.toISOString() }),
    })
  /** Keeps the keyboard beside where a row was, once it leaves the list. */
  const aside = (item: InboxItem) => {
    const at = items.findIndex(({ key }) => key === item.key)
    const to = (items[at + 1] ?? items[at - 1])?.key

    setLeaving({ gone: item.key, to })
    setAtTitle(!to)
  }
  const leave = (item: InboxItem, action: 'dismiss' | 'snooze', until?: Date) => {
    aside(item)
    send(item, action, until)
  }
  const toggleFollow = (item: InboxItem) => {
    // Followed and nothing else: unfollowing takes the row away.
    if (item.following && !item.reasons.includes('mention')) aside(item)
    follow.mutate(item, { onError: () => setLeaving(undefined) })
  }
  const dismiss = (item: InboxItem) => {
    leave(item, 'dismiss')
    toast.info(t('Item dismissed'), undefined, {
      dedupe: false,
      timeoutMs: 5_000,
      action: { label: t('Undo'), onClick: () => send(item, 'restore') },
    })
  }

  return (
    <section
      ref={section}
      aria-label={sources}
      className="flex-shrink-0 border-b border-line-control/70"
      onKeyDown={walk}
    >
      <div
        ref={title}
        tabIndex={-1}
        onBlur={() => setAtTitle(false)}
        className="px-4 pt-3 pb-1 text-[12px] font-medium text-tertiary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus"
      >
        {sources}
      </div>
      {read.isError && (
        <div role="status" className="flex flex-wrap items-center gap-2 px-4 py-2 text-[13px]">
          <span className="text-secondary">{t('Could not load {name}.', { name: sources })}</span>
          <Button size="xs" variant="secondary" onClick={() => void read.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {notices.map((account) => (
        <div
          key={account.id}
          role="status"
          className="flex flex-wrap items-center gap-2 px-4 py-2 text-[13px] text-secondary"
        >
          <span className="min-w-0 flex-1">{noticeText(account)}</span>
          {account.status === 'active' && account.gap && !account.gap.recovering && (
            <Button
              size="xs"
              variant="secondary"
              disabled={ack.isPending}
              onClick={() => ack.mutate({ accountId: account.id, until: account.gap!.to })}
            >
              {t('Got it')}
            </Button>
          )}
          {account.status === 'reconnect' && (
            <Button
              size="xs"
              variant="secondary"
              disabled={start.isPending}
              onClick={() => start.mutate({ source: account.source, accountId: account.id })}
            >
              {t('Sign in again')}
            </Button>
          )}
        </div>
      ))}
      <ul>
        {items.map((item) => (
          <InboxRow
            key={item.key}
            teamId={teamId}
            item={item}
            account={
              accounts.length > 1
                ? accounts.find(({ id }) => id === item.accountId)?.name
                : undefined
            }
            open={open === item.key}
            onToggle={() => {
              if (open !== item.key && !item.read) send(item, 'read')
              setOpen(open === item.key ? undefined : item.key)
            }}
            onRead={(seen) => send(item, seen ? 'read' : 'unread')}
            onSnooze={(until) => leave(item, 'snooze', until)}
            onDismiss={() => dismiss(item)}
            onFollow={() => toggleFollow(item)}
          />
        ))}
      </ul>
    </section>
  )
}
