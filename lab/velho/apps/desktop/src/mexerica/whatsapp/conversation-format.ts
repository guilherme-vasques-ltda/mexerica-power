import { locale } from '../../i18n'

import { waText } from './texts'

import type { WhatsappContact } from './contacts'

export const contactName = (contact: WhatsappContact) =>
  contact.group && contact.groupCode
    ? [`${waText.group()} #${contact.groupCode}`, contact.name].filter(Boolean).join(' · ')
    : (contact.name ?? contact.maskedNumber ?? waText.contactUnnamed())

export const shortTime = (at: string) => {
  const date = new Date(at)
  const today = new Date().toDateString() === date.toDateString()

  return date.toLocaleString(
    locale,
    today ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit' },
  )
}
