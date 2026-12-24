/** The official contact address, the one SUPPORT.md publishes. */
export const CONTACT_EMAIL = 'support@mexerica.app'

/** Windows refuses to open a longer address, so a longer message is copied instead. */
export const CONTACT_LINK_MAX = 2000

/** The email draft: the address, the subject and only what the person wrote. */
export function contactLink(subject: string, message: string): string {
  const body = message.trim().replace(/\r?\n/g, '\r\n')

  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
