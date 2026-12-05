import { createRequire } from 'node:module'

import { signedByRelease } from './release-signing.ts'

import type { AppUpdater } from 'electron-updater'
import type { GenericProvider } from 'electron-updater/out/providers/GenericProvider'

/** Where this product's Desktop updates are announced; package.json `publish` names the same. */
export const UPDATE_FEED_URL = 'https://download.mexerica.app/desktop/stable'

type Request = GenericProvider['httpRequest']

const UNSIGNED = 'is not signed with the release key'

/** Whether an update failed because its feed lacks a valid release signature. */
export function unsignedFeed(err: unknown): boolean {
  return err instanceof Error && err.message.includes(UNSIGNED)
}

/** The address of the signature published beside a feed file. */
export function signatureUrl(feed: URL): URL {
  const url = new URL(feed.href)

  url.pathname = `${url.pathname}.sig`

  return url
}

/**
 * Reads a feed file and its signature, and returns the file only when the
 * signature is valid. electron-updater trusts the sha512 in latest*.yml, so the
 * feed must prove it was published with the release key before anything it
 * names is downloaded.
 */
export async function verifiedFeed(
  request: (url: URL) => Promise<string | null>,
  url: URL,
  publicKey?: string,
): Promise<string> {
  const [text, signature] = await Promise.all([request(url), request(signatureUrl(url))])

  if (
    text == null ||
    signature == null ||
    !signedByRelease(Buffer.from(text, 'utf8'), signature, publicKey)
  )
    throw new Error(`The update feed ${url.pathname} ${UNSIGNED}`)

  return text
}

/**
 * Points the updater at the download site through a provider that accepts a
 * latest*.yml only with a valid release signature. Anything else fails the
 * check, so no update is downloaded and the app stays as it is.
 */
export function readSignedUpdateFeed(updater: AppUpdater): void {
  // Loaded at run time: electron-updater stays outside the bundle.
  const { GenericProvider: Generic } = createRequire(import.meta.url)(
    'electron-updater/out/providers/GenericProvider',
  ) as { GenericProvider: typeof GenericProvider }

  class SignedFeed extends Generic {
    override httpRequest(...args: Parameters<Request>): ReturnType<Request> {
      const [url, headers, cancellation] = args

      if (!url.pathname.endsWith('.yml')) return super.httpRequest(...args)

      return verifiedFeed((target) => super.httpRequest(target, headers, cancellation), url)
    }
  }

  // The custom provider receives these options, url included, as the generic one would.
  const feed = { provider: 'custom', updateProvider: SignedFeed, url: UPDATE_FEED_URL }

  updater.setFeedURL(feed as unknown as Parameters<AppUpdater['setFeedURL']>[0])
}
