// Where a bot file's bytes may be fetched from (MEP-180). The server hands every download out
// through its own ticket route (a person's bucket is read on the server), so only the app's server,
// at the origin and path prefix it is configured with, plus /mexerica-storage/objects/<ticket>, is taken.

const TICKET_PATH = /^\/mexerica-storage\/objects\/[\w.-]+$/u

/**
 * The link to fetch, or null: only the app server's /mexerica-storage/objects/<ticket>, without a
 * query, fragment or credentials. Any other link in an answer is never fetched.
 */
export function downloadUrl(raw: unknown, server: string): string | null {
  if (typeof raw !== 'object' || raw === null) return null
  const link = (raw as { url?: unknown }).url

  if (typeof link !== 'string') return null
  try {
    const url = new URL(link)
    const base = new URL(server)
    const prefix = base.pathname.replace(/\/$/u, '')

    if (url.origin !== base.origin || url.username || url.password || url.search || url.hash)
      return null
    if (!url.pathname.startsWith(`${prefix}/`)) return null

    return TICKET_PATH.test(url.pathname.slice(prefix.length)) ? url.toString() : null
  } catch {
    return null
  }
}
