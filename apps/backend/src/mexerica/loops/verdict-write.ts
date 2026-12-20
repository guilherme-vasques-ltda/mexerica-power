import { AppError } from '@/lib/errors'

import { OPEN_STATUSES } from './policy'
import { loops } from './store'
import { parseVerdictRecord } from './verdict'

import type { Loop } from './store'

/** Records an intermediate structured `## Verdict` / `## Veredito` snapshot on an open loop. */
export async function recordLoopVerdictWith(
  getLoop: () => Promise<Loop>,
  report: string,
  now = new Date(),
): Promise<Loop> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await getLoop()

    if (!OPEN_STATUSES.includes(existing.status)) {
      throw new AppError(409, 'loop_ended', `The loop already ended: ${existing.status}`)
    }
    const verdict = parseVerdictRecord(report, existing.verdict, now)

    if (!verdict) {
      throw new AppError(
        400,
        'invalid_request',
        'Include a ## Verdict or ## Veredito section with "- ITEM: STATE - short reason" lines.',
      )
    }
    const updated = await loops().findOneAndUpdate(
      {
        _id: existing._id,
        status: { $in: [...OPEN_STATUSES] },
        updatedAt: existing.updatedAt,
      },
      { $set: { verdict, updatedAt: now } },
      { returnDocument: 'after' },
    )

    if (updated) return updated
  }

  throw new AppError(409, 'loop_conflict', 'The loop changed while recording the verdict. Retry.')
}
