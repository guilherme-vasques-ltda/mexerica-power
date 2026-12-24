import { isWindows } from '../../lib/platform'

/** The official contact address, the one SUPPORT.md publishes. */
export const CONTACT_EMAIL = 'support@mexerica.app'

/** Windows refuses to open a longer address, so there a longer message is copied instead. */
const WINDOWS_LINK_MAX = 2000

export const contactLinkFits = (link: string, windows = isWindows) =>
  !windows || link.length <= WINDOWS_LINK_MAX

/** The email draft: the address, the subject and only what the person wrote. */
export function contactLink(subject: string, message: string): string {
  const body = message.trim().replace(/\r?\n/g, '\r\n')

  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
