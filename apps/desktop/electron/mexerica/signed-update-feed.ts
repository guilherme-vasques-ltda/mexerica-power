import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'

import {
  DESKTOP_VERSION,
  desktopFeedVersion,
  olderDesktopVersion,
  readDesktopAnnouncement,
} from './desktop-feed-announcement.ts'
import { desktopAnnouncementPath, readDesktopRecovery } from './desktop-feed-recovery.ts'
import { highestVersionFile } from './desktop-feed-state.ts'
import {
  DESKTOP_FEED_NAMES,
  DESKTOP_FEED_PATH,
  DESKTOP_RECOVERY,
  desktopUpdates,
} from './desktop-update-channel.ts'
import { signedByRelease } from './release-signing.ts'

import type { HighestVersion } from './desktop-feed-state.ts'
import type { DesktopRecoveryTrust, DesktopUpdateChannel } from './desktop-update-channel.ts'
import type { AppUpdater } from 'electron-updater'
import type { GenericProvider } from 'electron-updater/out/providers/GenericProvider'

export { highestVersionFile }

/** Where this product's Desktop updates are announced; package.json `publish` names the same. */
export const UPDATE_FEED_URL = desktopUpdates.url

type Request = GenericProvider['httpRequest']

const UNSIGNED = 'is not signed with the release key'

export type SignedFeedProof = { clear: () => void; read: () => string | null }

/** Whether an update failed because its feed lacks a valid release signature. */
export function unsignedFeed(err: unknown): boolean {
  return err instanceof Error && err.message.includes(UNSIGNED)
}

/** A valid signature says what is offered now, but nothing here may be installed from it: updates
 * are revoked, or it names a version older than one seen before. Unlike a check that failed. */
export class SignedRefusal extends Error {
  readonly offers: string | null

  constructor(message: string, offers: string | null) {
    super(message)
    this.offers = offers
  }
}

/** The address of the signature published beside a feed file. */
export function signatureUrl(feed: URL): URL {
  const url = new URL(feed.href)

  url.pathname = `${url.pathname}.sig`

  return url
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
  options: {
    publicKey?: string
    highest?: HighestVersion
    path?: string
    recovery?: DesktopRecoveryTrust
    recordProof?: (proof: string) => void
  } = {},
): Promise<string> {
  const path = options.path ?? desktopUpdates.path
  const name = DESKTOP_FEED_NAMES.find((feed) => url.pathname === `/${path}/${feed}`)

  if (!name) throw new Error(`Unexpected update feed path: ${url.pathname}`)
  const publicKey = options.publicKey ?? desktopUpdates.publicKey
  let text: string
  let policyId: string | undefined

  if (path === DESKTOP_FEED_PATH) {
    const announcement = new URL(url.href)
    const recovery = options.recovery ?? desktopUpdates.recovery

    if (!recovery || !options.highest?.activate)
      throw new Error('The Desktop recovery policy is not configured')
    const policyUrl = new URL(url.href)

    policyUrl.pathname = `/${DESKTOP_RECOVERY}`
    policyUrl.search = ''
    const policyText = await orMissing(request(policyUrl))

    if (policyText == null) throw new Error(`The Desktop recovery policy ${UNSIGNED}`)
    const policy = readDesktopRecovery(policyText, publicKey, recovery)

    options.highest.activate(policy)
    if (policy.publicKey === null)
      throw new SignedRefusal('Desktop updates are temporarily revoked', null)
    const announcementPath = desktopAnnouncementPath(policy.epoch)

    announcement.pathname = `/${announcementPath}`
    const content = await orMissing(request(announcement))

    if (content == null) throw new Error(`The update feed ${url.pathname} ${UNSIGNED}`)
    text = readDesktopAnnouncement(content, policy.publicKey, announcementPath).feeds[name]
    policyId = policy.id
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
  if (highest && olderDesktopVersion(version, highest))
    throw new SignedRefusal(
      `The update feed ${url.pathname} names ${version}, older than ${highest}`,
      version,
    )
  if (!highest || olderDesktopVersion(highest, version)) options.highest?.write(version)
  if (policyId)
    options.recordProof?.(`${policyId}:${createHash('sha256').update(text).digest('hex')}`)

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
): SignedFeedProof | null {
  const highest = highestVersionFile(stateFile)
  let proof: string | null = null
  // Loaded at run time: electron-updater stays outside the bundle.
  const { GenericProvider: Generic } = createRequire(import.meta.url)(
    'electron-updater/out/providers/GenericProvider',
  ) as { GenericProvider: typeof GenericProvider }

  class SignedFeed extends Generic {
    constructor(...[options, parent, runtime]: ConstructorParameters<typeof Generic>) {
      super(
        options,
        parent,
        channel.path === DESKTOP_FEED_PATH
          ? { ...runtime, isUseMultipleRangeRequest: false }
          : runtime,
      )
    }

    override httpRequest(...args: Parameters<Request>): ReturnType<Request> {
      const [url, headers, cancellation] = args

      if (!url.pathname.endsWith('.yml')) return super.httpRequest(...args)

      return verifiedFeed((target) => super.httpRequest(target, headers, cancellation), url, {
        highest,
        path: channel.path,
        publicKey: channel.publicKey,
        recovery: channel.recovery,
        recordProof: (verified) => {
          proof = verified
        },
      })
    }
  }

  // The custom provider receives these options, url included, as the generic one would.
  const feed = { provider: 'custom', updateProvider: SignedFeed, url: channel.url }

  updater.setFeedURL(feed as unknown as Parameters<AppUpdater['setFeedURL']>[0])

  return channel.recovery
    ? {
        clear: () => {
          proof = null
        },
        read: () => proof,
      }
    : null
}
