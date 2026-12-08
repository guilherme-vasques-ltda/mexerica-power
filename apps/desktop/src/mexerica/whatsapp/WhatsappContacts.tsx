import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'

import { ContactAvatar } from './ContactAvatar'
import { waText } from './texts'
import { useMarkContact, useWhatsappContacts } from './use-whatsapp'

import type { WhatsappContact } from './contacts'

function ContactRow({
  teamId,
  bot,
  contact,
  busy,
  onMark,
}: {
  teamId: string
  bot: string
  contact: WhatsappContact
  busy: boolean
  onMark: (marked: boolean) => void
}) {
  const name = contact.name ?? contact.maskedNumber ?? waText.contactUnnamed()

  return (
    <li className="flex items-center justify-between gap-3 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <ContactAvatar teamId={teamId} bot={bot} contact={contact} size={28} />
        <div className="min-w-0">
          <p className="truncate text-[13px] text-main">{name}</p>
          {contact.name && contact.maskedNumber && (
            <p className="text-xs text-secondary">{contact.maskedNumber}</p>
          )}
        </div>
      </div>
      <label className="flex shrink-0 items-center gap-2 text-xs text-secondary">
        {waText.contactWakes()}
        <Switch
          checked={contact.marked}
          disabled={busy}
          label={`${waText.contactWakes()}: ${name}`}
          onChange={onMark}
        />
      </label>
    </li>
  )
}

/**
 * The bot's contacts with the mark that lets each one wake it. Hidden on a server without the
 * contact routes; a contact shows up only after it writes to the number.
 */
export function WhatsappContacts({ teamId, bot }: { teamId: string; bot: string }) {
  const list = useWhatsappContacts(teamId, bot)
  const mark = useMarkContact(teamId, bot)
  const pages = list.data?.pages ?? []

  if (list.isPending || pages[0] === null) return null
  const contacts = pages.flatMap((page) => page?.contacts ?? [])

  return (
    <div className="space-y-2 border-t border-line-control pt-3">
      <p className="text-[13px] font-medium text-main">{waText.contacts()}</p>
      {list.isError && <p className="text-xs text-secondary">{waText.contactsFailed()}</p>}
      {!list.isError && contacts.length === 0 && (
        <p className="text-xs text-secondary">{waText.contactsEmpty()}</p>
      )}
      <ul>
        {contacts.map((contact) => (
          <ContactRow
            key={contact.id}
            teamId={teamId}
            bot={bot}
            contact={contact}
            busy={mark.isPending && mark.variables.contactId === contact.id}
            onMark={(marked) => mark.mutate({ contactId: contact.id, marked })}
          />
        ))}
      </ul>
      {list.hasNextPage && (
        <Button
          size="sm"
          variant="secondary"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {waText.loadMore()}
        </Button>
      )}
    </div>
  )
}
