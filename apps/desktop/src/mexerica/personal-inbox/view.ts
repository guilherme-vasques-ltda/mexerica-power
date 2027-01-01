import type { InboxItem, InboxMark, PersonalInbox } from '../../../shared/mexerica/personal-inbox'

/** What shows now: a snoozed item stays aside until its time. */
export const shownItems = (inbox: PersonalInbox | null | undefined, now = Date.now()) =>
  inbox?.items.filter((item) => !item.snoozedUntil || Date.parse(item.snoozedUntil) <= now) ?? []

export const unreadCount = (inbox: PersonalInbox | null | undefined, now = Date.now()) =>
  shownItems(inbox, now).filter((item) => !item.read).length

export const needsNotice = (account: PersonalInbox['accounts'][number]) =>
  account.status === 'reconnect' || account.coverage !== 'complete'

/**
 * Whether these sources leave nothing waiting: only once every account was read in full. A server
 * without them (null) has nothing to hold back; before the first answer nothing is known.
 */
export function inboxCaughtUp(inbox: PersonalInbox | null | undefined, now = Date.now()) {
  if (inbox === undefined) return false

  return (
    inbox === null || (!inbox.accounts.some(needsNotice) && shownItems(inbox, now).length === 0)
  )
}

function marked(item: InboxItem, { action, until }: InboxMark): InboxItem[] {
  if (action === 'dismiss') return []
  if (action === 'snooze') return [{ ...item, snoozedUntil: until }]
  if (action === 'restore') {
    const { snoozedUntil: _snoozed, ...rest } = item

    return [rest]
  }

  return [{ ...item, read: action === 'read' }]
}

/** The list as it will read once the server takes the mark. */
export const applyMark = (inbox: PersonalInbox, mark: InboxMark): PersonalInbox => ({
  ...inbox,
  items: inbox.items.flatMap((item) => (item.key === mark.key ? marked(item, mark) : [item])),
})
