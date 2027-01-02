const TICKET_PATH = /(\/mexerica-storage\/objects\/)[^/?#\s"'`]+/gu
const PUBLIC_LINK_PATH = /(\/mexerica-storage\/public\/)[^/?#\s"'`]+/gu
const GUEST_INVITE_PATH = /(\/mexerica-guest\/[^/?#\s]+\/enter\/)[^/?#\s"'\x60]+/gu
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

  // Traces can see the raw URL before routing interprets percent-encoded path characters.
  const guestPath = masked.includes('%')
    ? masked.replace(/%([0-9a-f]{2})/giu, (escaped, hex: string) => {
        const char = String.fromCharCode(Number.parseInt(hex, 16))

        return /[\w.~-]/u.test(char) ? char : escaped
      })
    : masked
  const guestMasked = guestPath.replace(GUEST_INVITE_PATH, '$1[invite]')

  return guestMasked === guestPath ? masked : guestMasked
}
