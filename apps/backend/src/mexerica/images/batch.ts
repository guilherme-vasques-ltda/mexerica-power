// The card where the person approves a batch of a Bot's own requests to fal.ai (`relay.ts`). The
// script shows the server each request first; the card says what the server read in them, and only the
// person's yes to all of it lets the pass send. A batch never changes: another one is another card.
import { AppError } from '@/lib/errors'

import { falEstimate, isFileValue, readEstimate } from './estimate'
import { cleanPrompt, imageAccess } from './orders'
import { botOfPass, falDigest, PASS_TTL_MS, passKey, readRequest, sha256 } from './relay'

import type { FalRelayDeps } from './relay'
import type { FalBatchItem, FalPass } from './relay-store'

/** More than any model of theirs takes, and little enough for a whole batch to be kept. */
const SHOWN_MAX = 60_000

export type FalBatchRefusal =
  | 'image_not_allowed'
  | 'image_key_missing'
  | 'fal_daily_limit'
  | 'fal_batch_changed'
  | 'fal_batch_expired'

const countFiles = (value: unknown): number => {
  if (isFileValue(value)) return 1
  if (typeof value !== 'object' || value === null) return 0

  return Object.values(value).reduce<number>((sum, item) => sum + countFiles(item), 0)
}

const withoutFiles = (_key: string, value: unknown) => (isFileValue(value) ? '[file]' : value)

const settingsOf = (input: Record<string, unknown>) =>
  Object.entries(input)
    .filter(([name, value]) => name !== 'prompt' && !isFileValue(value))
    .map(([name, value]) => {
      const said = typeof value === 'string' ? value : JSON.stringify(value, withoutFiles)

      return { name: cleanPrompt(name), value: cleanPrompt(said) }
    })

/** Keeps what one request of the batch says, for the card. It never sends it. */
export async function showFalRequest(
  deps: FalRelayDeps,
  pass: FalPass,
  endpoint: string,
  bytes: Uint8Array,
) {
  const digest = falDigest(endpoint, bytes)

  if (!pass.digests.includes(digest))
    throw new AppError(403, 'fal_not_approved', 'This pass was not given for this content')
  const { input } = readRequest(endpoint, bytes)
  const { key } = await passKey(deps, pass)

  if (pass.state !== 'waiting' || pass.items.some((item) => item.digest === digest)) return
  const prompt = typeof input.prompt === 'string' ? cleanPrompt(input.prompt) : ''
  const settings = settingsOf(input)

  // Never cut in silence: what the card cannot show is not approved.
  if (JSON.stringify([prompt, settings]).length > SHOWN_MAX)
    throw new AppError(422, 'fal_input_invalid', 'This request is too long to show on the card')
  const asked = falEstimate(key, endpoint, input)
  const answer = asked && (await deps.http(asked))

  await deps.relay.show(pass._id, {
    digest,
    endpoint,
    prompt,
    settings,
    files: countFiles(input),
    costMicros: answer?.ok && answer.status === 200 ? readEstimate(answer.bytes) : null,
  })
}

const inOrder = ({ digests, items }: FalPass) =>
  digests.flatMap((digest) => items.find((item) => item.digest === digest) ?? [])

const isShown = (pass: FalPass) => inOrder(pass).length === pass.digests.length

/** Null while a price is missing: a part of the cost never passes for all of it. */
function costOf(items: FalBatchItem[]): number | null {
  let sum = 0

  for (const { costMicros } of items) {
    if (costMicros === null) return null
    sum += costMicros
  }

  return sum
}

/** What a yes is tied to: every request, its price and whose it is. */
const batchDigest = (pass: FalPass) =>
  sha256(
    JSON.stringify([
      pass.batchId,
      pass.teamId,
      pass.botId,
      pass.ownerUserId,
      inOrder(pass).map((item) => [
        item.digest,
        item.endpoint,
        item.prompt,
        item.settings.map(({ name, value }) => [name, value]),
        item.files,
        item.costMicros,
      ]),
    ]),
  )

export function falBatchView(pass: FalPass, now: Date) {
  const items = inOrder(pass)
  const cost = costOf(items)
  const open = isShown(pass) ? ('waiting' as const) : ('preparing' as const)
  const undecided = pass.validUntil <= now ? ('expired' as const) : open

  return {
    id: pass.batchId,
    botId: pass.botId,
    teamId: pass.teamId,
    state: pass.state === 'waiting' ? undecided : pass.state,
    count: pass.digests.length,
    digest: batchDigest(pass),
    costUsd: cost === null || !isShown(pass) ? null : cost / 1_000_000,
    items: items.map(({ endpoint, prompt, settings, files }) => ({
      model: endpoint,
      prompt,
      settings,
      files,
    })),
  }
}

/** The person's yes to exactly what the card showed; from here on the pass sends each one, once. */
export async function approveFalBatch(
  deps: FalRelayDeps,
  pass: FalPass,
  digest: string,
): Promise<FalPass | FalBatchRefusal> {
  if (pass.state !== 'waiting') return pass
  const now = deps.now()

  if (pass.validUntil <= now) return 'fal_batch_expired'
  if (!isShown(pass) || digest !== batchDigest(pass)) return 'fal_batch_changed'
  const bot = botOfPass(pass)
  const access = await imageAccess(deps, bot)

  if (typeof access === 'string') return access
  const day = `fal:${now.toISOString().slice(0, 10)}`
  const giveBack = async (count: number) => {
    for (let back = 0; back < count; back++) await deps.usage.release(bot, day)
  }

  for (const taken of pass.digests.keys()) {
    if (await deps.usage.reserve(bot, day, deps.requestsPerDay())) continue
    await giveBack(taken)

    return 'fal_daily_limit'
  }
  const approved = await deps.relay.decide(pass.batchId, 'approved', now, {
    validUntil: new Date(now.getTime() + PASS_TTL_MS),
  })

  if (approved) {
    deps.log('mexerica.fal.batch_approved', { requests: pass.digests.length })

    return approved
  }
  await giveBack(pass.digests.length)

  return (await deps.relay.batch(pass.batchId)) ?? pass
}

/** The person's no. What was already approved stays as it was. */
export const refuseFalBatch = async (deps: FalRelayDeps, pass: FalPass): Promise<FalPass> =>
  (await deps.relay.decide(pass.batchId, 'refused', deps.now())) ??
  (await deps.relay.batch(pass.batchId)) ??
  pass
