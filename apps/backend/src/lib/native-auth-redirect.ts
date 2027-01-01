// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { appLink } from '@/mexerica/app-link'
import { isChromeExtensionRedirectUri } from '@/mexerica/chrome-extension/protocol'
import { webReturnUri } from '@/mexerica/web-return'

/**
 * RFC 8252 §7.3: a native app receives the redirect on a loopback interface
 * with a port chosen at runtime, so the port cannot be pinned. Everything else
 * is pinned as tightly as possible — including rejecting a pre-seeded query or
 * fragment, since we append our own parameters to this URL later and a caller
 * that could pre-set them could shadow ours.
 */
export function isLoopbackRedirectUri(raw: string): boolean {
  let url: URL

  try {
    url = new URL(raw)
  } catch {
    return false
  }

  if (url.protocol !== 'http:') return false
  // RFC 8252 prefers the IP literals; `localhost` is accepted because it is
  // what the shipped desktop app already binds and resolves to the same place.
  if (url.hostname !== '127.0.0.1' && url.hostname !== '[::1]' && url.hostname !== 'localhost')
    return false
  if (url.pathname !== '/callback') return false
  if (url.search !== '' || url.hash !== '') return false

  const port = Number(url.port)

  return Number.isInteger(port) && port >= 1024 && port <= 65535
}

export const isAllowedRedirectUri = (uri: string): boolean =>
  isLoopbackRedirectUri(uri) ||
  isChromeExtensionRedirectUri(uri) ||
  uri === appLink('google-callback') ||
  // The web client's own server, only while it is on, and only this address, letter for letter.
  uri === webReturnUri()
