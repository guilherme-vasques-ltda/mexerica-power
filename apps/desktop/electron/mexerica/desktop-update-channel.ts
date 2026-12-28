import feedTrust from './desktop-feed-trust.json' with { type: 'json' }

import { RELEASE_SIGNING_PUBLIC_KEY } from './release-signing.ts'

export const DESKTOP_DOWNLOAD_ORIGIN = 'https://download.mexerica.app'

export const DESKTOP_FEED_NAMES = ['latest-mac.yml', 'latest.yml', 'latest-linux.yml'] as const
export const DESKTOP_FEED_PATH = 'desktop/releases'
export const DESKTOP_ANNOUNCEMENT = `${DESKTOP_FEED_PATH}/current.json`
export const DESKTOP_FEED_PUBLIC_KEY: string | null = feedTrust.publicKey

export type DesktopUpdateChannel = { path: string; url: string; publicKey: string }

export function desktopUpdateChannel(publicKey: string | null): DesktopUpdateChannel {
  if (
    publicKey !== null &&
    (Buffer.from(publicKey, 'base64').toString('base64') !== publicKey ||
      Buffer.from(publicKey, 'base64').length !== 32 ||
      publicKey === RELEASE_SIGNING_PUBLIC_KEY)
  )
    throw new Error('Expected a separate public key for Desktop updates')

  const path = publicKey === null ? 'desktop/stable' : DESKTOP_FEED_PATH

  return {
    path,
    url: `${DESKTOP_DOWNLOAD_ORIGIN}/${path}`,
    publicKey: publicKey ?? RELEASE_SIGNING_PUBLIC_KEY,
  }
}

export const desktopUpdates = desktopUpdateChannel(DESKTOP_FEED_PUBLIC_KEY)
