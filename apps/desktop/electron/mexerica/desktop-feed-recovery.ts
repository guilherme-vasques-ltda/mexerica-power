import { createHash } from 'node:crypto'

import {
  DESKTOP_VERSION,
  olderDesktopVersion,
  signedDesktopPayload,
} from './desktop-feed-announcement.ts'
import {
  DESKTOP_ANNOUNCEMENT,
  DESKTOP_FEED_PATH,
  DESKTOP_RECOVERY,
  desktopPublicKey,
} from './desktop-update-channel.ts'

import type { DesktopRecoveryTrust } from './desktop-update-channel.ts'

export type DesktopRecovery = {
  epoch: number
  publicKey: string | null
  minVersion: string
  id: string
}

export function desktopAnnouncementPath(epoch: number): string {
  return epoch === 0 ? DESKTOP_ANNOUNCEMENT : `${DESKTOP_FEED_PATH}/epoch/${epoch}/current.json`
}

export function readDesktopRecovery(
  text: string,
  initialKey: string,
  { offlineKey, bridgeVersion }: DesktopRecoveryTrust,
): DesktopRecovery {
  const fail = () => new Error('The Desktop recovery policy is not signed with the release key')

  try {
    const bytes = signedDesktopPayload(text, DESKTOP_RECOVERY, offlineKey, 4096)
    const { epoch, publicKey, minVersion, ...extra } = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    ) as { epoch: unknown; publicKey: unknown; minVersion: unknown }

    if (
      Object.keys(extra).length !== 0 ||
      typeof epoch !== 'number' ||
      !Number.isSafeInteger(epoch) ||
      epoch < 0 ||
      typeof minVersion !== 'string' ||
      !DESKTOP_VERSION.test(minVersion) ||
      olderDesktopVersion(minVersion, bridgeVersion) ||
      (publicKey !== null && (!desktopPublicKey(publicKey) || publicKey === offlineKey)) ||
      (epoch === 0 && (publicKey !== initialKey || minVersion !== bridgeVersion)) ||
      (epoch !== 0 && publicKey === initialKey)
    )
      throw fail()

    return { epoch, publicKey, minVersion, id: createHash('sha256').update(bytes).digest('hex') }
  } catch {
    throw fail()
  }
}
