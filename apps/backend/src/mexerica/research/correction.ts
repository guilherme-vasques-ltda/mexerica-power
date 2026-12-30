import { createHash } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { assessClaim, materialChange } from './claim-evidence'
import { correctionClaim, privateCorrectionHead } from './correction-document'
import { canReadPinnedPage, pinPageReading, readPinnedPage } from './pinned-page'

import type { ClaimEvidence } from './claim-evidence'
import type { CorrectionDocument } from './correction-document'
import type { CorrectionAttempt, CorrectionStore } from './correction-store'
import type { ResearchRunDeps } from './run'
import type { ResearchService } from './services'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

const MINUTE = 60_000

export const CORRECTION_TTL = 24 * 60 * MINUTE

type ReviewRequest = {
  attempt: string
  document: CorrectionDocument
  claim: string
  sourceUrl: string
  service: ResearchService
  correction?: string
}

export type CorrectionDeps = {
  research: ResearchRunDeps
  store: CorrectionStore
  current: (bot: StorageBot, document: CorrectionDocument) => Promise<boolean>
  contains: (bot: StorageBot, document: CorrectionDocument, claim: string) => Promise<boolean>
}

export const correctionDocumentChecks = {
  current: async (bot: StorageBot, document: CorrectionDocument) =>
    Boolean(await privateCorrectionHead(bot, document).catch(() => null)),
  contains: correctionClaim,
}

const missing = () => new AppError(404, 'not_found', 'This private draft is unavailable')
const busy = () => new AppError(409, 'research_attempt_changed', 'Open a new check for this draft')
const digest = (text: string) => createHash('sha256').update(text).digest('hex')

function visible(result: ClaimEvidence | undefined, live: boolean): ClaimEvidence | undefined {
  if (!result || live) return result
  const { checkedAt, calls, usageUnknown } = result

  return { status: 'unproven', checkedAt, calls, ...(usageUnknown && { usageUnknown }) }
}

async function view(deps: CorrectionDeps, row: CorrectionAttempt, bot: StorageBot) {
  const live =
    (await deps.current(bot, row.document)) &&
    (await canReadPinnedPage(deps.research, bot, row.pin))
  const pending = row.second ?? row.first
  const interrupted =
    !pending.result && deps.research.now().getTime() - pending.startedAt.getTime() > 2 * MINUTE

  return {
    service: row.pin.access.service,
    url: row.pin.url,
    first: visible(row.first.result, live),
    second: visible(row.second?.result, live),
    state: !live ? 'changed' : interrupted ? 'interrupted' : pending.result ? 'ready' : 'reading',
  }
}

export async function checkCorrection(deps: CorrectionDeps, bot: StorageBot, input: ReviewRequest) {
  const { attempt, document, claim, sourceUrl, service, correction } = input
  const now = deps.research.now()
  const _id = `${bot.userId}:${attempt}`
  const authorize = () => deps.current(bot, document)
  let row = await deps.store.get(_id)
  let phase: 'first' | 'second' | undefined

  if (!row) {
    const age = now.getTime() - Number(attempt.split('-')[0])

    // An expired or erased id cannot open another attempt even after its row was cleaned up.
    if (correction !== undefined || age < -MINUTE || age > 5 * MINUTE) throw busy()
    if (!(await authorize()) || !(await deps.contains(bot, document, claim))) throw missing()
    const pin = await pinPageReading(deps.research, bot, sourceUrl)

    if (!pin || pin.access.service !== service) return { state: 'unavailable' }
    const next: CorrectionAttempt = {
      _id,
      userId: bot.userId,
      teamId: bot.teamId,
      botId: bot.sessionId,
      document,
      claimDigest: digest(claim),
      pin,
      first: { startedAt: now },
      expiresAt: new Date(now.getTime() + CORRECTION_TTL),
    }

    if (await deps.store.create(next)) phase = 'first'
    row = await deps.store.get(_id)
  }
  if (
    !row ||
    row.expiresAt <= now ||
    row.teamId !== bot.teamId ||
    row.botId !== bot.sessionId ||
    row.document.id !== document.id ||
    row.document.version !== document.version ||
    row.document.sequence !== document.sequence ||
    row.claimDigest !== digest(claim) ||
    row.pin.access.service !== service ||
    row.pin.url !== new URL(sourceUrl).href
  )
    throw busy()
  if (correction !== undefined) {
    if (!row.second && !materialChange(claim, correction))
      return { ...(await view(deps, row, bot)), state: 'unchanged' }
    if (row.second && row.second.claimDigest !== digest(correction)) throw busy()
    if (
      !row.second &&
      row.first.result?.status === 'contradiction' &&
      (await authorize()) &&
      (await canReadPinnedPage(deps.research, bot, row.pin))
    ) {
      if (await deps.store.takeSecond(_id, digest(correction), now)) phase = 'second'
      row = await deps.store.get(_id)
      if (!row || row.second?.claimDigest !== digest(correction)) throw busy()
    }
  }
  if (phase) {
    const reading = await readPinnedPage(
      deps.research,
      bot,
      { sessionId: bot.sessionId, turnKey: `correction:${attempt}` },
      row.pin,
      authorize,
    )

    await deps.store.finish(
      _id,
      phase,
      assessClaim(phase === 'first' ? claim : correction!, reading),
    )
    row = await deps.store.get(_id)
  }
  if (!row) throw missing()

  return view(deps, row, bot)
}
