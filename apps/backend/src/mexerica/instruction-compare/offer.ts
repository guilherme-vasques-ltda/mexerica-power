// What a comparison can be made of: the two texts and the cases already approved.
import { AppError } from '@/lib/errors'

import { listInterviews } from '../bot-interview/store'
import {
  getInstructionVersion,
  latestInstructionVersion,
  previousInstructionVersion,
} from '../instruction-versions/store'

import type { Texts } from './run'
import type { InterviewDoc } from '../bot-interview/store'

export const MIN_CASES = 3
export const MAX_CASES = 5

type Owned = { sessionId: string; userId: string }
type Instructed = Owned & { instructions?: string }

/** The newest version, only while its text is the one the Bot follows. */
async function versionInUse(bot: Instructed) {
  const newest = await latestInstructionVersion(bot.sessionId)

  return newest?.userId === bot.userId && newest.instructions === (bot.instructions ?? '')
    ? newest
    : null
}

const passed = async (bot: Owned) =>
  (await listInterviews(bot)).filter((row) => row.verdict === 'passed' && row.status === 'answered')

const byPrompt = (rows: InterviewDoc[]) => new Map(rows.map((row) => [row.prompt, row]))

export async function comparisonOffer(bot: Instructed) {
  const after = await versionInUse(bot)
  const before = after && (await previousInstructionVersion(bot.sessionId, bot.userId, after))
  // Newest first: a later repeat of a prompt wins over the earlier one.
  const cases = [...byPrompt((await passed(bot)).reverse()).values()]
    .sort((one, other) => other.createdAt.getTime() - one.createdAt.getTime())
    .slice(0, MAX_CASES)

  return {
    ...(after && before ? { beforeRevision: before.revision, afterRevision: after.revision } : {}),
    cases: cases.map(({ _id, title, prompt, watch }) => ({ id: _id, title, prompt, watch })),
  }
}

const stale = () =>
  new AppError(409, 'conflict', 'The instructions changed. Open the comparison again.')

/** Both texts, as long as both versions still exist. */
export async function versionTexts(
  bot: Owned,
  revisions: { beforeRevision: number; afterRevision: number },
): Promise<Texts> {
  const read = (revision: number) => getInstructionVersion(bot.sessionId, bot.userId, revision)
  const [before, after] = await Promise.all([
    read(revisions.beforeRevision),
    read(revisions.afterRevision),
  ])

  if (!before || !after) throw stale()

  return { before: before.instructions, after: after.instructions }
}

/** The texts for a new comparison: the newest version against an older, different one. */
export async function newTexts(
  bot: Instructed,
  revisions: { beforeRevision: number; afterRevision: number },
): Promise<Texts> {
  const newest = await versionInUse(bot)

  if (newest?.revision !== revisions.afterRevision) throw stale()
  if (revisions.beforeRevision >= revisions.afterRevision) throw stale()
  const texts = await versionTexts(bot, revisions)

  if (texts.before === texts.after) throw stale()

  return texts
}

/** The chosen cases, copied: old interviews are pruned. */
export async function chosenCases(bot: Owned, ids: string[]) {
  const rows = new Map((await passed(bot)).map((row) => [row._id, row]))
  const chosen = ids.flatMap((id) => rows.get(id) ?? [])

  if (chosen.length !== ids.length || byPrompt(chosen).size !== ids.length)
    throw new AppError(409, 'conflict', 'The approved cases changed. Open the comparison again.')

  return chosen.map(({ _id, title, prompt, watch }) => ({ id: _id, title, prompt, watch }))
}
