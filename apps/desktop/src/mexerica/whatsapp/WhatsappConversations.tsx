import clsx from 'clsx'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { CountBadge } from '../../components/ui/count-badge'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'

import { ContactAvatar } from './ContactAvatar'
import { contactMatches } from './contacts'
import { contactName, shortTime } from './conversation-format'
import { ReadFailed } from './ReadFailed'
import { mediaText, waText } from './texts'
import { useWhatsappContacts } from './use-whatsapp'
import { WhatsappConversation } from './WhatsappConversation'

import type { WhatsappContact } from './contacts'

type Filter = 'all' | 'unread' | 'groups'

const FILTERS: Record<Filter, (contact: WhatsappContact) => boolean> = {
  all: () => true,
  unread: (contact) => contact.unread > 0,
  groups: (contact) => contact.group,
}

function preview(contact: WhatsappContact) {
  const last = contact.last

  if (!last) return null
  const shown = last.text || mediaText[last.media ?? 'other']()

  if (last.by === 'bot') return waText.lastByBot(shown)
  if (last.by === 'phone') return waText.lastByPhone(shown)

  return shown
}

function Row({
  teamId,
  bot,
  contact,
  open,
  onOpen,
}: {
  teamId: string
  bot: string
  contact: WhatsappContact
  open: boolean
  onOpen: () => void
}) {
  const shown = preview(contact)

  return (
    <li>
      <button
        type="button"
        aria-current={open || undefined}
        onClick={onOpen}
        className={clsx(
          'flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left hover:bg-state-hover',
          open && 'bg-state-hover',
        )}
      >
        <ContactAvatar teamId={teamId} bot={bot} contact={contact} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate text-[13px] font-medium text-main">{contactName(contact)}</p>
            {contact.lastAt && (
              <span className="shrink-0 text-[11px] text-tertiary">
                {shortTime(contact.lastAt)}
              </span>
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs text-secondary">{shown ?? contact.maskedNumber}</p>
            {contact.unread > 0 && (
              <CountBadge count={contact.unread} label={waText.unreadCount(contact.unread)} />
            )}
          </div>
        </div>
      </button>
    </li>
  )
}

/**
 * The bot's WhatsApp conversations, read only, for its owner: the list with search and filters
 * beside the open conversation. Everything stays in memory while the screen is open.
 */
export function WhatsappConversations({
  teamId,
  bot,
  connected,
  host = false,
}: {
  teamId: string
  bot: string
  connected: boolean
  /** The bridge runs on the bot's computer (MEP-397): an offline host pauses WhatsApp. */
  host?: boolean
}) {
  const list = useWhatsappContacts(teamId, bot, true)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const contacts = (list.data?.pages ?? []).flatMap((page) => page?.contacts ?? [])
  const shown = contacts.filter((c) => FILTERS[filter](c) && contactMatches(c, query))
  const open = contacts.find((contact) => contact.id === openId)
  const unread = contacts.filter(FILTERS.unread).length

  if (list.isError && !list.data)
    return <ReadFailed text={waText.conversationsFailed()} onRetry={() => void list.refetch()} />

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-72 shrink-0 flex-col border-r border-line-control">
        <div className="space-y-2 border-b border-line-control p-3">
          {!connected && (
            <p className="text-xs text-warning">
              {host ? waText.hostPaused() : waText.notConnected()}
            </p>
          )}
          {list.isError && (
            <ReadFailed text={waText.conversationsFailed()} onRetry={() => void list.refetch()} />
          )}
          <InputGroup>
            <InputGroupInput
              className={`${fieldClass} h-8`}
              type="search"
              autoComplete="off"
              spellCheck={false}
              aria-label={waText.search()}
              placeholder={waText.search()}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </InputGroup>
          <div className="flex gap-1" role="group">
            {(['all', 'unread', 'groups'] as const).map((name) => (
              <Button
                key={name}
                size="xs"
                variant={filter === name ? 'secondary' : 'ghost'}
                aria-pressed={filter === name}
                onClick={() => setFilter(name)}
              >
                {name === 'all' && waText.filterAll()}
                {name === 'unread' &&
                  (unread ? `${waText.filterUnread()} ${String(unread)}` : waText.filterUnread())}
                {name === 'groups' && waText.filterGroups()}
              </Button>
            ))}
          </div>
        </div>
        <ul className={clsx('min-h-0 flex-1 overflow-y-auto', !connected && 'opacity-70')}>
          {shown.map((contact) => (
            <Row
              key={contact.id}
              teamId={teamId}
              bot={bot}
              contact={contact}
              open={contact.id === openId}
              onOpen={() => setOpenId(contact.id)}
            />
          ))}
          {!list.isPending && shown.length === 0 && (
            <li className="px-3 py-4 text-xs text-secondary">
              {contacts.length ? waText.conversationsNoMatch() : waText.conversationsEmpty()}
            </li>
          )}
          {list.hasNextPage && (
            <li className="p-3">
              <Button
                size="sm"
                variant="secondary"
                disabled={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                {waText.loadMore()}
              </Button>
            </li>
          )}
        </ul>
      </aside>
      {open ? (
        <WhatsappConversation key={open.id} teamId={teamId} bot={bot} contact={open} />
      ) : (
        <p className="flex flex-1 items-center justify-center text-[13px] text-secondary">
          {waText.pickConversation()}
        </p>
      )}
    </div>
  )
}
