import { createHash, sign } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { readDesktopAnnouncement } from '../../electron/mexerica/desktop-feed-announcement.ts'
import {
  DESKTOP_ANNOUNCEMENT,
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

function newer(candidate, current) {
  const previous = current.split('.').map(Number)
  const diff = candidate.split('.').map((part, i) => Number(part) - previous[i])

  return (diff.find((part) => part !== 0) ?? 0) > 0
}

function signAnnouncement(cut, feeds, privateKey, publicKey) {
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
  const signature = sign(null, signedMessage(DESKTOP_ANNOUNCEMENT, payload), privateKey)
  const text = `${JSON.stringify({ payload: payload.toString('base64'), signature: signature.toString('base64') })}\n`

  readDesktopAnnouncement(text, publicKey)

  return Buffer.from(text)
}

export async function publishDesktopAnnouncement({
  dir,
  receipt,
  approval,
  privateKey,
  publicKey,
  store,
}) {
  requireThat(
    desktopUpdateChannel(publicKey).path === DESKTOP_FEED_PATH,
    'Desktop publication is not configured',
  )
  checkDesktopSigningKey(privateKey, publicKey)
  const { cut, files, feeds } = await approvedDesktopFiles(dir, receipt, approval)
  const next = signAnnouncement(cut, feeds, privateKey, publicKey)
  const previous = await store.read(DESKTOP_ANNOUNCEMENT)

  if (previous) {
    requireThat(strongTag(previous.etag), 'Cannot identify the current Desktop announcement')
    requireThat(
      (await store.readEdge(DESKTOP_ANNOUNCEMENT)).equals(previous.bytes),
      'Current Desktop announcement differs at the edge',
    )
    if (!previous.bytes.equals(empty)) {
      const live = readDesktopAnnouncement(previous.bytes.toString('utf8'), publicKey)

      requireThat(
        newer(cut.version, live.version),
        'Release is not newer than the live announcement',
      )
      const backup = `rollback/${live.version}/${digest(previous.bytes)}.json`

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
  let owned = true
  try {
    owned = await store.put(DESKTOP_ANNOUNCEMENT, next, previous?.etag ?? null)
    requireThat(owned, 'Desktop announcement changed while publishing')
    requireThat(
      (await store.read(DESKTOP_ANNOUNCEMENT))?.bytes.equals(next),
      'Desktop announcement differs at the origin',
    )
    requireThat(
      (await store.readEdge(DESKTOP_ANNOUNCEMENT)).equals(next),
      'Desktop announcement differs at the edge',
    )
    for (const file of staged) await store.verifyFile(...file)
  } catch (error) {
    if (!owned) throw error

    try {
      const latest = await store.read(DESKTOP_ANNOUNCEMENT)

      if (latest?.bytes.equals(next)) {
        const restore = previous?.bytes ?? empty

        requireThat(strongTag(latest.etag), 'Cannot identify the Desktop announcement for rollback')
        requireThat(
          await store.put(DESKTOP_ANNOUNCEMENT, restore, latest.etag),
          'Desktop announcement changed during rollback',
        )
        requireThat(
          (await store.read(DESKTOP_ANNOUNCEMENT))?.bytes.equals(restore),
          'Rollback differs at the origin',
        )
        requireThat(
          (await store.readEdge(DESKTOP_ANNOUNCEMENT)).equals(restore),
          'Rollback differs at the edge',
        )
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
