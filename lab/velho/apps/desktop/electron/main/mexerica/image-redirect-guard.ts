import { loadsOnItsOwn } from '../../../src/mexerica/external-image-policy.ts'

import type { ImageTrust } from '../../../src/mexerica/external-image-policy.ts'
import type { Session } from 'electron'

type Headers = Record<string, string | string[]>

function locationOf(headers: Headers | undefined): string | undefined {
  const key = Object.keys(headers ?? {}).find((name) => name.toLowerCase() === 'location')
  const value = key ? headers?.[key] : undefined

  return Array.isArray(value) ? value[0] : value
}

const resolved = (location: string, base: string) => URL.parse(location, base)?.href ?? ''

/**
 * An image that loads on its own, from the configured server, does not follow a redirect to anywhere
 * else: the renderer decides what loads by itself, and the browser would otherwise follow the answer
 * wherever it points. The redirect is cancelled before the next request leaves. Only images are judged;
 * an image the person chose to load, and the rest of the app's traffic, keep their own redirects.
 */
export function guardImageRedirects(
  target: Pick<Session, 'webRequest'>,
  trust: () => ImageTrust,
): void {
  target.webRequest.onHeadersReceived(
    { urls: ['https://*/*', 'http://*/*'] },
    (details, callback) => {
      const next =
        details.resourceType === 'image' ? locationOf(details.responseHeaders) : undefined
      const redirected = details.statusCode >= 300 && details.statusCode < 400 && next !== undefined
      const refused =
        redirected &&
        loadsOnItsOwn(details.url, trust()) &&
        !loadsOnItsOwn(resolved(next, details.url), trust())

      callback(refused ? { cancel: true } : {})
    },
  )
}
