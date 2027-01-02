const TICKET_PATH = /(\/mexerica-storage\/objects\/)[^/?#\s"'\x60]+/gu
const LINK_PATH =
  /(\/(?:mexerica-storage\/(?:public|review)|cloud-sale-simulator\/checkout)\/)[^/?#\s"'\x60]+/gu
const GUEST_INVITE_PATH = /(\/mexerica-guest\/[^/?#\s]+\/enter\/)[^/?#\s"'\x60]+/gu
const BRIDGE_KEY_PATH = /(\/mexerica-bot-bridge\/k\/)[^/?#\s"'\x60]+/gu

const maskPaths = (value: string) =>
  value
    .replace(TICKET_PATH, '$1[ticket]')
    .replace(LINK_PATH, '$1[link]')
    .replace(GUEST_INVITE_PATH, '$1[invite]')
    .replace(BRIDGE_KEY_PATH, '$1[key]')

/** Keeps private links out of logs and traces. */
export function maskStorageTickets(value: string): string {
  const masked = maskPaths(value)

  if (!masked.includes('%')) return masked
  // Traces can see the raw URL before routing interprets percent-encoded path characters.
  const decoded = masked.replace(/%([0-9a-f]{2})/giu, (escaped, hex: string) => {
    const char = String.fromCharCode(Number.parseInt(hex, 16))

    return /[\w.~-]/u.test(char) ? char : escaped
  })
  const decodedMasked = maskPaths(decoded)

  return decodedMasked === decoded ? masked : decodedMasked
}
