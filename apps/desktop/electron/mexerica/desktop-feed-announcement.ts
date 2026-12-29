import { DESKTOP_ANNOUNCEMENT, DESKTOP_FEED_NAMES } from './desktop-update-channel.ts'
import { signedByRelease } from './release-signing.ts'

export const DESKTOP_VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$(?!\s)/u
export const MAX_ANNOUNCEMENT_BYTES = 5 * 1024 * 1024

type FeedName = (typeof DESKTOP_FEED_NAMES)[number]

export function desktopFeedVersion(text: string): string | undefined {
  return /^version:\s*['"]?([^'"\s]+)/mu.exec(text)?.[1]
}

export function olderDesktopVersion(a: string, b: string): boolean {
  const before = b.split('.').map(Number)
  const diff = a.split('.').map((part, i) => Number(part) - before[i])

  return (diff.find((part) => part !== 0) ?? 0) < 0
}

export function signedDesktopPayload(text: string, path: string, publicKey: string, limit: number) {
  const fail = () => new Error('The Desktop announcement is not signed with the release key')

  if (Buffer.byteLength(text) > limit) throw fail()
  const { payload, signature } = JSON.parse(text) as { payload: unknown; signature: unknown }

  if (typeof payload !== 'string' || typeof signature !== 'string') throw fail()
  const bytes = Buffer.from(payload, 'base64')

  if (bytes.toString('base64') !== payload || !signedByRelease(path, bytes, signature, publicKey))
    throw fail()

  return bytes
}

export function readDesktopAnnouncement(
  text: string,
  publicKey: string,
  path = DESKTOP_ANNOUNCEMENT,
) {
  const fail = () => new Error('The Desktop announcement is not signed with the release key')

  try {
    const bytes = signedDesktopPayload(text, path, publicKey, MAX_ANNOUNCEMENT_BYTES)
    const { version, feeds } = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    ) as { version: unknown; feeds: Record<string, unknown> | null }

    if (
      typeof version !== 'string' ||
      !DESKTOP_VERSION.test(version) ||
      !feeds ||
      Object.keys(feeds).length !== DESKTOP_FEED_NAMES.length ||
      !DESKTOP_FEED_NAMES.every(
        (name) => typeof feeds[name] === 'string' && desktopFeedVersion(feeds[name]) === version,
      )
    )
      throw fail()

    return { version, feeds: feeds as Record<FeedName, string> }
  } catch {
    throw fail()
  }
}
