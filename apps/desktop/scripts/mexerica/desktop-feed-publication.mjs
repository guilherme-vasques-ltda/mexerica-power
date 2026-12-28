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

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const empty = Buffer.from('{}\n')
const strongTag = (etag) => typeof etag === 'string' && /^"[\x21\x23-\x7e]+"$/u.test(etag)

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

export async function publishDesktopAnnouncement({
  dir,
  receipt,
  approval,
  privateKey,
  policy,
  confirmPolicy,
  store,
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
  const next = signAnnouncement(path, cut, feeds, privateKey, publicKey)
  const previous = await store.read(path)

  if (previous) {
    requireThat(strongTag(previous.etag), 'Cannot identify the current Desktop announcement')
    requireThat(
      (await store.readEdge(path)).equals(previous.bytes),
      'Current Desktop announcement differs at the edge',
    )
    if (!previous.bytes.equals(empty)) {
      const live = readDesktopAnnouncement(previous.bytes.toString('utf8'), publicKey, path)

      requireThat(
        olderDesktopVersion(live.version, cut.version),
        'Release is not newer than the live announcement',
      )
      const backup = `rollback/${epoch}/${live.version}/${digest(previous.bytes)}.json`

      await store.put(backup, previous.bytes, null, true)
      requireThat(
        (await store.read(backup))?.bytes.equals(previous.bytes),
        'Desktop rollback backup differs',
      )
    }
  }
  const staged = []

  for (const [name, approved] of Object.entries(files)) {
    if (feeds.has(name)) continue
    const bytes = await readFile(join(dir, name))
    const key = `${DESKTOP_FEED_PATH}/${name}`

    requireThat(
      bytes.length === approved.size && digest(bytes) === approved.sha256,
      `Local file differs: ${name}`,
    )
    await store.put(key, bytes, null, true)
    await store.verifyFile(key, approved, bytes[0])
    staged.push([key, approved, bytes[0]])
  }
  await confirmPolicy(policy)
  let owned = true
  try {
    owned = await store.put(path, next, previous?.etag ?? null)
    requireThat(owned, 'Desktop announcement changed while publishing')
    requireThat(
      (await store.read(path))?.bytes.equals(next),
      'Desktop announcement differs at the origin',
    )
    requireThat(
      (await store.readEdge(path)).equals(next),
      'Desktop announcement differs at the edge',
    )
    for (const file of staged) await store.verifyFile(...file)
    await confirmPolicy(policy)
  } catch (error) {
    if (!owned) throw error

    try {
      const latest = await store.read(path)

      if (latest?.bytes.equals(next)) {
        const restore = previous?.bytes ?? empty

        requireThat(strongTag(latest.etag), 'Cannot identify the Desktop announcement for rollback')
        requireThat(
          await store.put(path, restore, latest.etag),
          'Desktop announcement changed during rollback',
        )
        requireThat(
          (await store.read(path))?.bytes.equals(restore),
          'Rollback differs at the origin',
        )
        requireThat((await store.readEdge(path)).equals(restore), 'Rollback differs at the edge')
      } else if ((latest?.etag ?? null) !== (previous?.etag ?? null)) {
        throw new Error('Another version is live; this attempt cannot restore it')
      }
    } catch (rollback) {
      throw new AggregateError(
        [error, rollback],
        'Desktop publication interrupted and rollback could not be confirmed',
      )
    }
    throw error
  }
}
