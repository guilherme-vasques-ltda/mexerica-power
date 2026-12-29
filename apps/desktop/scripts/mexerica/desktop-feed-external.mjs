import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import {
  olderDesktopVersion,
  readDesktopAnnouncement,
} from '../../electron/mexerica/desktop-feed-announcement.ts'
import {
  desktopAnnouncementPath,
  readDesktopRecovery,
} from '../../electron/mexerica/desktop-feed-recovery.ts'
import {
  DESKTOP_FEED_NAMES,
  DESKTOP_FEED_PATH,
  DESKTOP_RECOVERY,
  desktopUpdates,
} from '../../electron/mexerica/desktop-update-channel.ts'

import { desktopDigest } from './desktop-feed-publication.mjs'
import { verifiedDesktopReceipt } from './desktop-feed-release.mjs'
import { desktopFeedStore } from './desktop-feed-store.mjs'

export function approvedRecoveryInput(encoded, channel) {
  if (!channel.recovery || typeof encoded !== 'string' || encoded.length > 6000)
    throw new Error('The offline Desktop policy is not configured')
  const bytes = Buffer.from(encoded, 'base64')

  if (bytes.toString('base64') !== encoded)
    throw new Error('Expected the signed Desktop policy in base64')

  return readDesktopRecovery(bytes.toString('utf8'), channel.publicKey, channel.recovery)
}

export async function checkPublicDesktopRelease({
  receipt,
  hash,
  phase,
  channel,
  store,
  workflow,
}) {
  const { cut, files } = verifiedDesktopReceipt(receipt, hash)

  if (!['before', 'after'].includes(phase)) throw new Error('Expected before or after')
  if (cut.workflow !== workflow || !channel.recovery)
    throw new Error('Check from the receipt’s release tools commit')
  const checkPolicy = async () => {
    const read = (await store.readEdge(DESKTOP_RECOVERY)).toString('utf8')
    const policy = readDesktopRecovery(read, channel.publicKey, channel.recovery)

    if (
      policy.id !== cut.policyDigest ||
      !policy.publicKey ||
      olderDesktopVersion(cut.version, policy.minVersion)
    )
      throw new Error('The public recovery policy differs from the approved receipt')

    return policy
  }
  const policy = await checkPolicy()
  const installers = Object.entries(files).filter(([name]) => !DESKTOP_FEED_NAMES.includes(name))
  let announcement

  for (const [name, approved] of installers)
    await store.verifyPublicFile(`${DESKTOP_FEED_PATH}/${name}`, approved)

  if (phase === 'after') {
    const path = desktopAnnouncementPath(policy.epoch)
    const bytes = await store.readEdge(path)
    const live = readDesktopAnnouncement(bytes.toString('utf8'), policy.publicKey, path)

    if (
      live.version !== cut.version ||
      !DESKTOP_FEED_NAMES.every((name) => desktopDigest(live.feeds[name]) === files[name].sha256)
    )
      throw new Error('The public announcement differs from the approved receipt')
    announcement = desktopDigest(bytes)
  }
  await checkPolicy()

  return { run: cut.run, version: cut.version, policy: policy.id, installers, announcement }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [phase, filename, hash] = process.argv.slice(2)

  if (!filename || !/^[a-f0-9]{64}$/u.test(hash))
    throw new Error('Usage: desktop-feed-external.mjs before|after receipt.json RECEIPT_SHA256')
  const workflow = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const result = await checkPublicDesktopRelease({
    receipt: await readFile(filename),
    hash,
    phase,
    workflow,
    channel: desktopUpdates,
    store: desktopFeedStore({}),
  })

  console.log(
    `Public Desktop ${phase} check passed for version ${result.version}, run ${result.run}.`,
  )
  console.log(`Verified receipt SHA-256: ${hash}`)
  console.log(`Verified recovery policy SHA-256: ${result.policy}`)
  if (result.announcement) console.log(`Verified announcement SHA-256: ${result.announcement}`)
  for (const [name, { size, sha256 }] of result.installers)
    console.log(`${name}: ${size} bytes, SHA-256 ${sha256}, Range 206`)
}
