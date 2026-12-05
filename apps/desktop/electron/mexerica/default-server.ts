import { apiUrl, DEFAULT_API_URL } from '../api-endpoint.ts'

/**
 * Whether the app talks to the default backend: the same scheme, host (a
 * trailing dot aside) and port. Updates come from this product's own feed, so
 * they follow only this backend, not a self-hosted one or one that merely shares
 * its host name.
 */
export function onDefaultServer(api = apiUrl()): boolean {
  if (!URL.canParse(api)) return false
  const url = new URL(api)

  url.hostname = url.hostname.replace(/\.$/u, '')

  return url.origin === new URL(DEFAULT_API_URL).origin
}
