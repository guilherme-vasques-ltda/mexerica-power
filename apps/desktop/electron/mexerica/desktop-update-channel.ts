import feedTrust from './desktop-feed-trust.json' with { type: 'json' }

import { RELEASE_SIGNING_PUBLIC_KEY } from './release-signing.ts'

export const DESKTOP_DOWNLOAD_ORIGIN = 'https://download.mexerica.app'

export const DESKTOP_FEED_NAMES = ['latest-mac.yml', 'latest.yml', 'latest-linux.yml'] as const
export const DESKTOP_FEED_PATH = 'desktop/releases'
export const DESKTOP_ANNOUNCEMENT = `${DESKTOP_FEED_PATH}/current.json`
export const DESKTOP_RECOVERY = 'desktop/recovery/current.json'
export const DESKTOP_FEED_PUBLIC_KEY = feedTrust.publicKey as string | null
export const DESKTOP_BRIDGE_VERSION = feedTrust.bridgeVersion as string | null

export type DesktopRecoveryTrust = { offlineKey: string; bridgeVersion: string }
export type DesktopUpdateChannel = {
  path: string
  url: string
  publicKey: string
  recovery?: DesktopRecoveryTrust
}

export function desktopPublicKey(publicKey: unknown): publicKey is string {
  return (
    typeof publicKey === 'string' &&
    Buffer.from(publicKey, 'base64').length === 32 &&
    Buffer.from(publicKey, 'base64').toString('base64') === publicKey
  )
}

export function desktopUpdateChannel(
  publicKey: string | null,
  recovery?: DesktopRecoveryTrust,
): DesktopUpdateChannel {
  if (
    publicKey !== null &&
    (!desktopPublicKey(publicKey) || publicKey === RELEASE_SIGNING_PUBLIC_KEY)
  )
    throw new Error('Expected a separate public key for Desktop updates')

  const path = publicKey === null ? 'desktop/stable' : DESKTOP_FEED_PATH

  return {
    path,
    url: `${DESKTOP_DOWNLOAD_ORIGIN}/${path}`,
    publicKey: publicKey ?? RELEASE_SIGNING_PUBLIC_KEY,
    recovery,
  }
}

if ((DESKTOP_FEED_PUBLIC_KEY === null) !== (DESKTOP_BRIDGE_VERSION === null))
  throw new Error('The Desktop update channel requires an exact bridge and public key')

export const desktopUpdates = desktopUpdateChannel(
  DESKTOP_FEED_PUBLIC_KEY,
  DESKTOP_BRIDGE_VERSION === null
    ? undefined
    : { offlineKey: RELEASE_SIGNING_PUBLIC_KEY, bridgeVersion: DESKTOP_BRIDGE_VERSION },
)
