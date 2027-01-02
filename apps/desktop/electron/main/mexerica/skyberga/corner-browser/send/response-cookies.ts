import { getPublicSuffix } from 'tldts'
import type { CookiesSetDetails, Session } from 'electron'

const ATTRIBUTES = new Set([
  'domain',
  'path',
  'secure',
  'httponly',
  'samesite',
  'expires',
  'max-age',
])
const SAME_SITE: Record<string, NonNullable<CookiesSetDetails['sameSite']>> = {
  lax: 'lax',
  strict: 'strict',
  none: 'no_restriction',
}

function attributesOf(parts: string[]) {
  const attributes = new Map<string, string | true>()

  for (const part of parts) {
    const equals = part.indexOf('=')
    const key = (equals < 0 ? part : part.slice(0, equals)).trim().toLowerCase()

    if (!ATTRIBUTES.has(key) || attributes.has(key)) return null
    attributes.set(key, equals < 0 ? true : part.slice(equals + 1).trim())
  }

  return attributes
}

function expiration(attributes: ReadonlyMap<string, string | true>, now: number) {
  const maxAge = attributes.get('max-age')
  const expires = attributes.get('expires')

  if (maxAge !== undefined) {
    if (typeof maxAge !== 'string' || !/^-?\d{1,10}$/u.test(maxAge)) return null
    const seconds = Number(maxAge)

    return now + (seconds <= 0 ? -1 : Math.min(seconds, 400 * 86400))
  }
  if (expires === undefined) return undefined
  if (typeof expires !== 'string' || !Number.isFinite(Date.parse(expires))) return null

  return Math.min(Date.parse(expires) / 1000, now + 400 * 86400)
}

export function admitResponseCookie(
  header: string,
  source: URL,
  now: number,
): CookiesSetDetails | null {
  if (source.protocol !== 'https:' || header.length > 4096 || /[\r\n\0]/u.test(header)) return null
  const [pair = '', ...parts] = header.split(';').map((part) => part.trim())
  const equals = pair.indexOf('=')
  const name = pair.slice(0, equals)
  const value = pair.slice(equals + 1)

  if (
    equals <= 0 ||
    !/^[\w!#$%&'*+.^`|~-]+$/u.test(name) ||
    !/^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/u.test(value)
  )
    return null
  const attributes = attributesOf(parts)

  if (!attributes) return null
  const hostname = source.hostname
  const domain = attributes.get('domain')

  if (
    domain !== undefined &&
    (typeof domain !== 'string' ||
      domain.replace(/^\./u, '').toLowerCase() !== hostname ||
      getPublicSuffix(hostname, { allowPrivateDomains: true }) === hostname)
  )
    return null
  const path =
    attributes.get('path') ?? (source.pathname.slice(0, source.pathname.lastIndexOf('/')) || '/')
  const rawSameSite = attributes.get('samesite')
  const sameSite =
    rawSameSite === undefined
      ? 'unspecified'
      : typeof rawSameSite === 'string' && Object.hasOwn(SAME_SITE, rawSameSite.toLowerCase())
        ? SAME_SITE[rawSameSite.toLowerCase()]
        : undefined
  const secure = attributes.get('secure') === true
  const httpOnly = attributes.get('httponly') === true
  const expirationDate = expiration(attributes, now)

  if (
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    (attributes.has('secure') && !secure) ||
    (attributes.has('httponly') && !httpOnly) ||
    !sameSite ||
    (sameSite === 'no_restriction' && !secure) ||
    expirationDate === null ||
    (/^__secure-/iu.test(name) && !secure) ||
    (/^__host-/iu.test(name) && (!secure || domain !== undefined || attributes.get('path') !== '/'))
  )
    return null

  return {
    url: source.href,
    name,
    value,
    path,
    secure,
    httpOnly,
    sameSite,
    ...(domain === undefined ? {} : { domain: hostname }),
    ...(expirationDate === undefined ? {} : { expirationDate }),
  }
}

export async function applyResponseCookies(
  session: Session,
  source: URL,
  headers: string[],
  current: () => boolean,
) {
  const now = Date.now() / 1000
  const accepted = headers.map((header) => admitResponseCookie(header, source, now))

  if (session.storagePath !== null || accepted.some((item) => !item)) return false
  try {
    for (const cookie of accepted) {
      if (!cookie || !current()) return false
      await session.cookies.set(cookie)
    }

    return true
  } catch {
    return false
  }
}
