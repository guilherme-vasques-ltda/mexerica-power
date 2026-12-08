import { Avatar } from '../../components/Avatar'

import { useContactPicture } from './use-whatsapp'

import type { WhatsappContact } from './contacts'

/** The contact's WhatsApp picture, or its initials when it has none or WhatsApp hides it. */
export function ContactAvatar({
  teamId,
  bot,
  contact,
  size = 32,
}: {
  teamId: string
  bot: string
  contact: WhatsappContact
  size?: number
}) {
  const src = useContactPicture(teamId, bot, contact.id)
  // Without a name, the visible end of the number stands in for initials.
  const name = contact.name ?? contact.maskedNumber?.replace(/\D/gu, '').slice(-2) ?? '?'

  return <Avatar src={src} name={name} size={size} className="rounded-full" />
}
