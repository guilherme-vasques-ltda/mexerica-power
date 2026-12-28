// A sent image order until its end: asked about until fal.ai is done, then checked and saved in the
// Bot's private files. It only reads from fal.ai: nothing here ever sends an order again.
import { IMAGE_SIGNATURES } from '@/mexerica/chat-ui/link-unfurl'

import {
  falDownload,
  falFileToken,
  falResult,
  falStatus,
  needsFileToken,
  readFileToken,
  readResult,
  readStatus,
} from './fal'
import { botOf, ended, imageAccess, stopAtFal } from './orders'

import type { ImageDeps } from './orders'
import type { ImageEnd, ImageOrder } from './types'
import type { StoredVoiceKey } from '@/mexerica/voice/keys'

/** Longer than one round of questions and the download may take. */
const LEASE_MS = 4 * 60_000

/** fal.ai keeps a result it was told not to store for one hour. */
export const GIVE_UP_MS = 65 * 60_000

const AGAIN = 'again'

/** The finished image's bytes, checked by what they are; or how the order ends without them. */
async function fetchImage(
  deps: ImageDeps,
  key: string,
  url: string,
): Promise<{ bytes: Uint8Array; type: string } | ImageEnd | typeof AGAIN> {
  let token: string | null = null

  if (needsFileToken(url)) {
    const answer = await deps.http(falFileToken(key))

    token = answer.ok ? readFileToken(answer.bytes) : null
    if (!token) return AGAIN
  }
  const file = await deps.http(falDownload(url, token))

  if (!file.ok) return file.why === 'network' ? AGAIN : { state: 'failed', problem: 'bad_file' }
  if (file.status !== 200) return AGAIN
  const type = ['image/jpeg', 'image/png'].find((one) => IMAGE_SIGNATURES[one]!(file.bytes))

  return type ? { bytes: file.bytes, type } : { state: 'failed', problem: 'bad_file' }
}

/** A file name from the first words of the text. */
export function imageName(prompt: string, type: string): string {
  const words = prompt
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()
    .slice(0, 48)
    .trim()

  return `${words || 'image'}.${type === 'image/png' ? 'png' : 'jpg'}`
}

/** One round of questions about an order fal.ai took. It only reads: it never sends again. */
async function collect(
  deps: ImageDeps,
  order: ImageOrder,
  stored: StoredVoiceKey,
  leaseId: string,
): Promise<ImageEnd | typeof AGAIN> {
  const bot = botOf(order)

  // A server that stopped after saving left the file; it is not taken twice.
  if (order.file && (await deps.files.saved(bot, order.file)))
    return { state: 'ready', file: order.file }
  const id = order.requestId ?? ''
  const key = deps.sealer.open(stored.secret)
  const asked = await deps.http(falStatus(key, id))

  if (!asked.ok) return AGAIN
  if (asked.status === 401) {
    await deps.keys.mark(order.ownerUserId, 'fal', stored.revision, 'invalid', deps.now())

    return { state: 'failed', problem: 'key_refused' }
  }
  if (asked.status === 404) return { state: 'uncertain', problem: 'lost' }
  const status = readStatus(asked.bytes)

  if (status === 'failed') return { state: 'failed', problem: 'refused' }
  if (status !== 'done') return AGAIN
  const answer = await deps.http(falResult(key, id))

  if (!answer.ok || answer.status >= 500) return AGAIN
  if (answer.status === 404) return { state: 'uncertain', problem: 'lost' }
  if (answer.status !== 200) return { state: 'failed', problem: 'refused' }
  const result = readResult(answer.bytes)

  if ('problem' in result) return { state: 'failed', problem: result.problem }
  const image = await fetchImage(deps, key, result.url)

  if (image === AGAIN || 'state' in image) return image
  // The download takes a while: a permission taken away meanwhile holds for the delivery too.
  if (typeof (await imageAccess(deps, bot)) === 'string')
    return { state: 'failed', problem: 'revoked' }
  const file = await deps.files.save(
    bot,
    { name: imageName(order.prompt, image.type), ...image },
    (begun) => deps.orders.savingVerified(order._id, leaseId, begun),
  )

  if (file === 'no_space') return { state: 'failed', problem: 'no_space' }

  return file ? { state: 'ready', file } : AGAIN
}

/** Takes a running order one round further; true once there is nothing left to do here. */
export async function pursueImage(deps: ImageDeps, id: string): Promise<boolean> {
  const now = deps.now()
  const order = await deps.orders.lease(id, now, new Date(now.getTime() + LEASE_MS))

  if (!order?.leaseId) return (await deps.orders.get(id))?.state !== 'running'
  const { leaseId } = order
  const bot = botOf(order)
  let outcome: ImageEnd | typeof AGAIN = AGAIN

  try {
    if (order.file && order.verifiedFileId !== order.file.id) {
      await deps.files.holdUnverified(bot, order.file)
      outcome = { state: 'failed', problem: 'bad_file' }
    } else {
      const access = await imageAccess(deps, bot)

      if (typeof access === 'string') {
        outcome = { state: 'failed', problem: 'revoked' }
        if (order.requestId) await stopAtFal(deps, order, order.requestId).catch(() => undefined)
      } else outcome = await collect(deps, order, access, leaseId)
    }
  } catch {
    deps.log('mexerica.images.round_failed', { order_id: id })
  }
  if (outcome === AGAIN && now.getTime() - (order.sentAt?.getTime() ?? 0) > GIVE_UP_MS)
    outcome = { state: 'uncertain', problem: 'lost' }
  if (outcome === AGAIN) {
    await deps.orders.release(id, leaseId, deps.now())

    return false
  }
  const done = await ended(deps, order, ['running'], outcome, leaseId)

  // Canceled while the file was being saved: nobody will be shown it.
  if (!done && outcome.file) await deps.files.drop(bot, outcome.file).catch(() => undefined)

  return true
}

/** Settles what a stopped server left: doubtful sends stay in doubt, taken orders are asked about. */
export async function sweepImages(deps: ImageDeps): Promise<void> {
  if (!deps.settings().enabled) return
  const stranded = await deps.orders.strand(deps.now())

  if (stranded) deps.log('mexerica.images.stranded', { orders: stranded })
  for (const id of await deps.orders.due(deps.now())) await pursueImage(deps, id)
}
