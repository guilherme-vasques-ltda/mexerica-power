import { webDestination } from './destination.ts'
import type { Cookie, CookiesSetDetails } from 'electron'

export function cookieToRestore(
  cookie: Cookie,
  partitioned: boolean | undefined,
  now: number,
): CookiesSetDetails | null {
  if (
    partitioned !== false ||
    cookie.session !== false ||
    typeof cookie.expirationDate !== 'number' ||
    !Number.isFinite(cookie.expirationDate) ||
    cookie.expirationDate <= now ||
    typeof cookie.domain !== 'string' ||
    typeof cookie.hostOnly !== 'boolean' ||
    typeof cookie.path !== 'string' ||
    !cookie.path.startsWith('/') ||
    typeof cookie.sameSite !== 'string'
  )
    return null
  const hostname = cookie.domain.replace(/^\./u, '')
  const url = webDestination(`https://${hostname}`)

  if (!url || url.hostname !== hostname || url.pathname !== '/') return null
  url.pathname = cookie.path

  return {
    url: url.href,
    name: cookie.name,
    value: cookie.value,
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite,
    expirationDate: cookie.expirationDate,
    ...(cookie.hostOnly ? {} : { domain: cookie.domain }),
  }
}
