// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MongoServerError } from 'mongodb'

import { agentMemories } from './shared'

import type { AgentMemoryRecord } from '../types'
import type { Document } from 'mongodb'

// On a large personal collection Mongo can favour the owner's _id index and
// fetch every record even for one rare word. Use the existing partial term
// index only for queries that require opted-in terms. Ticket regexes must
// still find codes outside the indexed word budget.
export async function lexicalRecall(pipeline: Document[], ticketNumber?: string) {
  const run = (hint?: Document, stages = pipeline) =>
    agentMemories()
      .aggregate<AgentMemoryRecord>(stages, { maxTimeMS: 150, allowDiskUse: false, hint })
      .toArray()

  try {
    if (!ticketNumber) return await run({ ownerUserId: 1, teamId: 1, recallTerms: 1 })
    // Index the numeric token already present in title/text, then require the
    // whole ticket and original authorization before scoring and limiting.
    const candidates = await run(undefined, [
      { $match: { $text: { $search: ticketNumber } } },
      ...pipeline,
    ])

    if (candidates.length) return candidates
  } catch (error) {
    if (!(error instanceof MongoServerError)) throw error
    const missing = error.code === 27 || (error.code === 2 && /hint/iu.test(error.message))

    if (!missing) throw error
  }

  // A missing index during startup or a tokenizer miss must not hide legacy
  // records. Preserve the same ACL, regex, ranking and limit on fallback.
  return run()
}
