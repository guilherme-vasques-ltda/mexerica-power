// The site of a typed Vault entry (MEP-561): kept and shown as its https origin only.

// https://, a host of letters, digits, marks, dots and hyphens, an optional port, then nothing
// but a path, query or fragment without spaces or backslashes. Anything a URL parser would mend
// (`https:x`, `https://@x`, `\\`, `%41`, a line break, a bare IPv6 or user info) is refused, so
// every client reaches the same origin or none.
const SITE = /^https:\/\/([\p{L}\p{N}\p{M}.-]+)(?::(\d{1,5}))?(?:[/?#][^\s\\]*)?$/iu
const ASCII = /^[\x21-\x7E]*$/

/** The site's origin only: https, no user or password; path, query and fragment are dropped. */
export function siteOrigin(input: string): string | null {
  const match = SITE.exec(input.trim())

  if (!match) return null
  const host = match[1]
  const port = match[2] as string | undefined
  const suffix = port === undefined ? '' : `:${port}`

  if (host.startsWith('.') || host.endsWith('.') || host.includes('..')) return null
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65_535 || port.startsWith('0')))
    return null
  let url: URL

  try {
    url = new URL(`https://${host}${suffix}`)
  } catch {
    return null
  }
  // An ASCII host may only change case; a numeric one the parser rewrites (0x7f.1) is refused.
  if (ASCII.test(host) && url.hostname !== host.toLowerCase()) return null

  return url.origin
}
