const TICKET_PATH = /(\/mexerica-storage\/objects\/)[^/?#\s"'`]+/gu

/** A storage ticket opens its file to whoever holds it, so no log or trace keeps one. */
export function maskStorageTickets(value: string): string {
  return value.includes('/mexerica-storage/objects/')
    ? value.replace(TICKET_PATH, '$1[ticket]')
    : value
}
