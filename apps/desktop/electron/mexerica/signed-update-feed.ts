import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import {
  DESKTOP_VERSION,
  desktopFeedVersion,
  readDesktopAnnouncement,
} from './desktop-feed-announcement.ts'
import {
  DESKTOP_ANNOUNCEMENT,
  DESKTOP_FEED_NAMES,
  DESKTOP_FEED_PATH,
  desktopUpdates,
} from './desktop-update-channel.ts'
import { signedByRelease } from './release-signing.ts'

import type { DesktopUpdateChannel } from './desktop-update-channel.ts'
import type { AppUpdater } from 'electron-updater'
import type { GenericProvider } from 'electron-updater/out/providers/GenericProvider'

/** Where this product's Desktop updates are announced; package.json `publish` names the same. */
export const UPDATE_FEED_URL = desktopUpdates.url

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

/** The newest version a signed feed has named on this computer, kept across launches. */
export type HighestVersion = { read: () => string | null; write: (version: string) => void }

export function highestVersionFile(path: string): HighestVersion {
  return {
    // Only a missing file means no feed was read yet; anything else fails the
    // check rather than forgetting the newest version seen.
    read: () => {
      let text: string

      try {
        text = readFileSync(path, 'utf8')
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw err
      }
      const { version } = JSON.parse(text) as { version?: unknown }

      if (typeof version !== 'string' || !DESKTOP_VERSION.test(version))
        throw new Error(`${path} names no valid version`)

      return version
    },
    // Written beside it and renamed over it, so a crash never leaves it half written.
    write: (version) => {
      const next = `${path}.${process.pid}.tmp`

      writeFileSync(next, JSON.stringify({ version }))
      renameSync(next, path)
    },
  }
}

const parts = (version: string) => version.split('.').map(Number)

/** Whether `a` is older than `b` by major, minor and patch. */
function older(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b)]

  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) < (y[i] ?? 0)

  return false
}

/** A missing file reads as null, so a feed without its signature is refused as unsigned. */
async function orMissing(read: Promise<string | null>): Promise<string | null> {
  try {
    return await read
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode === 404) return null
    throw err
  }
}

/**
 * Reads a feed file and its signature, and returns the file only when the
 * signature is valid for this very file and the version it names is not older
 * than one a signed feed named before. electron-updater trusts the sha512 in
 * latest*.yml, so the feed must prove it was published with the release key
 * before anything it names is downloaded, and an older signed feed served again
 * cannot take the place of a newer one.
 */
export async function verifiedFeed(
  request: (url: URL) => Promise<string | null>,
  url: URL,
  options: { publicKey?: string; highest?: HighestVersion; path?: string } = {},
): Promise<string> {
  const path = options.path ?? desktopUpdates.path
  const name = DESKTOP_FEED_NAMES.find((feed) => url.pathname === `/${path}/${feed}`)

  if (!name) throw new Error(`Unexpected update feed path: ${url.pathname}`)
  const publicKey = options.publicKey ?? desktopUpdates.publicKey
  let text: string

  if (path === DESKTOP_FEED_PATH) {
    const announcement = new URL(url.href)

    announcement.pathname = `/${DESKTOP_ANNOUNCEMENT}`
    const content = await orMissing(request(announcement))

    if (content == null) throw new Error(`The update feed ${url.pathname} ${UNSIGNED}`)
    text = readDesktopAnnouncement(content, publicKey).feeds[name]
  } else {
    const [body, signature] = await Promise.all([
      orMissing(request(url)),
      orMissing(request(signatureUrl(url))),
    ])

    if (
      body == null ||
      signature == null ||
      !signedByRelease(`${path}/${name}`, Buffer.from(body, 'utf8'), signature, publicKey)
    )
      throw new Error(`The update feed ${url.pathname} ${UNSIGNED}`)
    text = body
  }
  const version = desktopFeedVersion(text)
  const highest = options.highest?.read()

  if (!version || !DESKTOP_VERSION.test(version))
    throw new Error(`The update feed ${url.pathname} names no valid version`)
  if (highest && older(version, highest))
    throw new Error(`The update feed ${url.pathname} names ${version}, older than ${highest}`)
  if (!highest || older(highest, version)) options.highest?.write(version)

  return text
}

/**
 * Points the updater at the download site through a provider that accepts a
 * latest*.yml only with a valid release signature. Anything else fails the
 * check, so no update is downloaded and the app stays as it is. `stateFile`
 * keeps the newest version a signed feed named.
 */
export function readSignedUpdateFeed(
  updater: AppUpdater,
  stateFile: string,
  channel: DesktopUpdateChannel = desktopUpdates,
): void {
  const highest = highestVersionFile(stateFile)
  // Loaded at run time: electron-updater stays outside the bundle.
  const { GenericProvider: Generic } = createRequire(import.meta.url)(
    'electron-updater/out/providers/GenericProvider',
  ) as { GenericProvider: typeof GenericProvider }

  class SignedFeed extends Generic {
    override httpRequest(...args: Parameters<Request>): ReturnType<Request> {
      const [url, headers, cancellation] = args

      if (!url.pathname.endsWith('.yml')) return super.httpRequest(...args)

      return verifiedFeed((target) => super.httpRequest(target, headers, cancellation), url, {
        highest,
        path: channel.path,
        publicKey: channel.publicKey,
      })
    }
  }

  // The custom provider receives these options, url included, as the generic one would.
  const feed = { provider: 'custom', updateProvider: SignedFeed, url: channel.url }

  updater.setFeedURL(feed as unknown as Parameters<AppUpdater['setFeedURL']>[0])
}
