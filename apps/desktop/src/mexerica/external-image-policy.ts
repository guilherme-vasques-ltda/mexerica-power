import { isOriginHostUrl } from './origin-host-guard.ts'

/** Where the app runs and which servers are its own: the only places an image loads from by itself. */
export type ImageTrust = { page: string; serverOrigins: readonly string[] }

const R2_SUFFIX = '.r2.cloudflarestorage.com'

const bareHost = (host: string) => host.toLowerCase().replace(/\.$/u, '')

function parse(src: string, page: string): URL | null {
  try {
    return new URL(src, page)
  } catch {
    return null
  }
}

const NO_NETWORK = new Set(['data:', 'blob:'])

const isOwnServer = (url: URL, { page, serverOrigins }: ImageTrust) =>
  url.protocol === 'https:' &&
  serverOrigins.some((origin) => parse(origin, page)?.origin === url.origin)

const isSignedAttachment = (url: URL) =>
  url.protocol === 'https:' &&
  bareHost(url.hostname).endsWith(R2_SUFFIX) &&
  url.searchParams.has('X-Amz-Signature')

/**
 * Whether an image loads without a click: no network at all (the app's own pages and files, `data:` and
 * `blob:`), the app's own server, or a signed attachment link on R2. Any other address waits for the person.
 */
export function loadsOnItsOwn(src: string, trust: ImageTrust): boolean {
  const url = parse(src, trust.page)
  const own = parse(trust.page, trust.page)

  if (!url || isOriginHostUrl(src)) return false
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return NO_NETWORK.has(url.protocol) || url.protocol === own?.protocol
  if (url.username || url.password) return false

  return url.origin === own?.origin || isOwnServer(url, trust) || isSignedAttachment(url)
}

/** The domain a card names for `src`, or null when the address can never be loaded, even on a click. */
export function cardHost(src: string, page: string): string | null {
  const url = parse(src, page)

  if (url?.protocol !== 'https:' || url.username || url.password || isOriginHostUrl(src))
    return null

  return bareHost(url.hostname) || null
}

const approved = new Set<string>()

/** The images the person clicked to load, for as long as the app runs. */
export const approvedImages = {
  has: (src: string) => approved.has(src),
  add: (src: string) => {
    approved.add(src)
  },
}

/** The current page and the servers this app talks to; outside the app only the page counts. */
export function currentImageTrust(): ImageTrust {
  const api = (globalThis as { api?: { webBaseUrl?: string; apiUrlSync?: () => string } }).api
  const page = 'location' in globalThis ? globalThis.location.href : 'https://local.invalid/'
  const serverOrigins = [api?.webBaseUrl, api?.apiUrlSync?.()].filter(
    (value): value is string => typeof value === 'string' && value !== '',
  )

  return { page, serverOrigins }
}
