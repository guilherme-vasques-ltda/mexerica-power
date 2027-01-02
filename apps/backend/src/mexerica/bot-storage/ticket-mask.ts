const SLASH = '(?:/|%2f)'
const SEGMENT_CHAR = String.raw`(?:(?!%(?:2[36f]|3f))[^/?#&\s"'\x60])`
const VALUE = `${SEGMENT_CHAR}+`
// Guest IDs are UUIDs. Even when fully encoded they take at most three ASCII characters per byte.
const GUEST_ID = `${SEGMENT_CHAR}{1,108}`

// Match escaped route letters as well as escaped separators without rewriting the logged text.
const path = (route: string) =>
  route
    .split('/')
    .map((segment) =>
      segment === ':id'
        ? GUEST_ID
        : segment.replace(/[a-z-]/gu, (char) =>
            char === '-'
              ? '(?:-|%2d)'
              : `(?:${char}|%${char.charCodeAt(0).toString(16)}|%${char.toUpperCase().charCodeAt(0).toString(16)})`,
          ),
    )
    .join(SLASH)

const routes = [
  `(${path('mexerica-storage/objects')})`,
  `(${path('mexerica-guest/:id/enter')})`,
  `(${path('mexerica-bot-bridge/k')})`,
  `${path('mexerica-storage')}${SLASH}(?:${path('public')}|${path('review')})`,
  path('cloud-sale-simulator/checkout'),
]
const PRIVATE_PATH = new RegExp(`(${SLASH}(?:${routes.join('|')})${SLASH})${VALUE}`, 'giu')

/** Keeps private links out of logs and traces. */
export function maskStorageTickets(value: string): string {
  return value.replace(
    PRIVATE_PATH,
    (_match, prefix: string, ticket?: string, invite?: string, key?: string) =>
      prefix + ((ticket && '[ticket]') || (invite && '[invite]') || (key && '[key]') || '[link]'),
  )
}
