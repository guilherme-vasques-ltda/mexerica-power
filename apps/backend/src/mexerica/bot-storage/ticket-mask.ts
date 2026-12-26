const TICKET_PATH = /(\/mexerica-storage\/objects\/)[^/?#\s"'`]+/gu
const PUBLIC_LINK_PATH = /(\/mexerica-storage\/public\/)[^/?#\s"'`]+/gu
const BRIDGE_KEY_PATH = /(\/mexerica-bot-bridge\/k\/)[^/?#\s"'`]+/gu

/**
 * A storage ticket or a public link opens its file to whoever holds it, and an external Bot's
 * private address opens its conversation, so no log or trace keeps any of them.
 */
export function maskStorageTickets(value: string): string {
  let masked = value

  if (masked.includes('/mexerica-storage/objects/'))
    masked = masked.replace(TICKET_PATH, '$1[ticket]')
  if (masked.includes('/mexerica-storage/public/'))
    masked = masked.replace(PUBLIC_LINK_PATH, '$1[link]')
  if (masked.includes('/mexerica-bot-bridge/k/'))
    masked = masked.replace(BRIDGE_KEY_PATH, '$1[key]')

  return masked
}
