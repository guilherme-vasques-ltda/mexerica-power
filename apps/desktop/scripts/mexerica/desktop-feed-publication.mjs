import { createHash, sign } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  olderDesktopVersion,
  readDesktopAnnouncement,
} from '../../electron/mexerica/desktop-feed-announcement.ts'
import { desktopAnnouncementPath } from '../../electron/mexerica/desktop-feed-recovery.ts'
import {
  DESKTOP_FEED_PATH,
  desktopUpdateChannel,
} from '../../electron/mexerica/desktop-update-channel.ts'
import { signedMessage } from '../../electron/mexerica/release-signing.ts'

import { approvedDesktopFiles, checkDesktopSigningKey } from './desktop-feed-release.mjs'

export const desktopDigest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const empty = Buffer.from('{}\n')
const strongTag = (etag) => typeof etag === 'string' && /^"[\x21\x23-\x7e]+"$/u.test(etag)
const backupPath = (epoch, bytes) => `rollback/${epoch}/${desktopDigest(bytes)}.json`

function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

function signAnnouncement(path, cut, feeds, privateKey, publicKey) {
  const payload = Buffer.from(
    JSON.stringify({
      version: cut.version,
      feeds: Object.fromEntries(
        [...feeds].map(([name, bytes]) => [
          name,
          new TextDecoder('utf-8', { fatal: true }).decode(bytes),
        ]),
      ),
    }),
  )
  const signature = sign(null, signedMessage(path, payload), privateKey)
  const text = `${JSON.stringify({ payload: payload.toString('base64'), signature: signature.toString('base64') })}\n`

  readDesktopAnnouncement(text, publicKey, path)

  return Buffer.from(text)
}

export async function stageDesktopFiles({ dir, receipt, approval, store }) {
  const { files, feeds } = await approvedDesktopFiles(dir, receipt, approval)

  for (const [name, approved] of Object.entries(files)) {
    if (feeds.has(name)) continue
    const bytes = await readFile(join(dir, name))
    const key = `${DESKTOP_FEED_PATH}/${name}`

    requireThat(
      bytes.length === approved.size && desktopDigest(bytes) === approved.sha256,
      `Local file differs: ${name}`,
    )
    await store.stageFile(key, bytes)
    await store.verifyOriginFile(key, approved)
  }
}

export async function publishDesktopAnnouncement({
  dir,
  receipt,
  approval,
  privateKey,
  policy,
  store,
  record,
}) {
  const { publicKey, epoch, minVersion } = policy

  requireThat(
    Number.isSafeInteger(epoch) &&
      epoch >= 0 &&
      desktopUpdateChannel(publicKey).path === DESKTOP_FEED_PATH,
    'Desktop publication is not configured',
  )
  checkDesktopSigningKey(privateKey, publicKey)
  const { cut, files, feeds } = await approvedDesktopFiles(dir, receipt, approval)

  requireThat(
    !olderDesktopVersion(cut.version, minVersion),
    'Release is older than the recovery policy',
  )
  const path = desktopAnnouncementPath(epoch)
  const previous = await store.read(path)
  const previousBytes = previous?.bytes ?? empty

  if (previous)
    requireThat(strongTag(previous.etag), 'Cannot identify the current Desktop announcement')
  const next = signAnnouncement(path, cut, feeds, privateKey, publicKey)
  const alreadyLive = previousBytes.equals(next)

  if (!alreadyLive && !previousBytes.equals(empty)) {
    const live = readDesktopAnnouncement(previousBytes.toString('utf8'), publicKey, path)

    requireThat(
      olderDesktopVersion(live.version, cut.version),
      'Release is not newer than the live announcement',
    )
  }
  const verifyFiles = async () => {
    for (const [name, approved] of Object.entries(files))
      if (!feeds.has(name)) await store.verifyOriginFile(`${DESKTOP_FEED_PATH}/${name}`, approved)
  }

  await verifyFiles()
  if (alreadyLive) return
  const backup = backupPath(epoch, previousBytes)

  await store.put(backup, previousBytes, null, true)
  requireThat(
    (await store.read(backup))?.bytes.equals(previousBytes),
    'Desktop rollback backup differs',
  )
  await record({
    liveDigest: desktopDigest(next),
    backupDigest: desktopDigest(previousBytes),
    epoch,
  })
  const changed = await store.put(path, next, previous?.etag ?? null)

  requireThat(changed, 'Desktop announcement changed while publishing')
  requireThat(
    (await store.read(path))?.bytes.equals(next),
    'Desktop announcement differs at the origin',
  )
  await verifyFiles()
}

export async function restoreDesktopAnnouncement({ store, policy, liveDigest, backupDigest }) {
  const { epoch, publicKey } = policy

  requireThat(publicKey, 'Desktop update policy has been revoked')
  requireThat(
    [liveDigest, backupDigest].every(
      (hash) => typeof hash === 'string' && /^[a-f0-9]{64}$/u.test(hash),
    ) && liveDigest !== backupDigest,
    'Expected the published and backup SHA-256 digests',
  )
  const path = desktopAnnouncementPath(epoch)
  const current = await store.read(path)
  const before = await store.read(`rollback/${epoch}/${backupDigest}.json`)

  requireThat(
    strongTag(current?.etag) && desktopDigest(current.bytes) === liveDigest,
    'The active announcement differs from the expected release',
  )
  requireThat(before && desktopDigest(before.bytes) === backupDigest, 'The rollback backup differs')
  const live = readDesktopAnnouncement(current.bytes.toString('utf8'), publicKey, path)

  if (!before.bytes.equals(empty)) {
    const backup = readDesktopAnnouncement(before.bytes.toString('utf8'), publicKey, path)

    requireThat(
      olderDesktopVersion(backup.version, live.version),
      'The rollback is not an earlier version',
    )
  }
  requireThat(
    await store.put(path, before.bytes, current.etag),
    'Desktop announcement changed during rollback',
  )
  requireThat(
    (await store.read(path))?.bytes.equals(before.bytes),
    'Rollback differs at the origin',
  )
}
