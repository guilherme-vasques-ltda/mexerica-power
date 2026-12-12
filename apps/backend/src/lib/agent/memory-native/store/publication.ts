// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MongoServerError } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { lockMemoryPreferences } from '@/mexerica/memory-control/settings'

import { createProposal, publishProposal } from './proposals'

type Draft = Parameters<typeof createProposal>[0]
type Publication = Awaited<ReturnType<typeof publishProposal>>

/** Bind the audit draft, live version, predecessor and current source policy
 * to a single commit. A rejected proposal must leave no recoverable draft. */
export async function savePlaybook(input: Draft): Promise<Publication> {
  const abort = new Error('Rejected Playbook')
  let result: Publication = { ok: false, error: 'Memory unavailable for this source' }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await withTransaction(async (session) => {
        if (!(await lockMemoryPreferences(input, input.conversationId, session))) {
          result = { ok: false, error: 'Memory unavailable for this source' }
          throw abort
        }
        const draft = await createProposal(input, session)

        result = draft.ok
          ? await publishProposal(
              { teamId: input.teamId, userId: input.userId, proposalId: draft.proposalId },
              session,
            )
          : draft
        if (!result.ok) throw abort
      })

      return result
    } catch (error) {
      if (error === abort) return result
      // Concurrent first saves may race on a unique index during upsert.
      if (!(error instanceof MongoServerError && error.code === 11000 && attempt === 0)) throw error
    }
  }

  return result
}
