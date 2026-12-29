// The audit journal of an erased team or account. Its rows go outside the job's transaction, as
// the AI run records do; a row written later makes the domain found again.
import { config } from '@/config'
import { db } from '@/lib/db'

import { sameId } from './steps'

import type { Domain, Kind, Target } from './types'
import type { Document } from 'mongodb'

const journal = () => db().collection('agent_journal')
const sealed = () => Boolean(config.journal.s3Bucket)

const filterFor = (kind: Kind, target: Target): Document =>
  kind === 'team' ? { 'actor.teamId': sameId(target.id) } : { 'actor.userId': target.id }

/** The row's place and hashes, with no person, team or content. */
const ERASED = {
  _id: '$_id',
  sessionId: '$sessionId',
  eventId: { $concat: ['erased|', '$sessionId', '|', { $toString: '$seq' }] },
  seq: '$seq',
  ts: '$ts',
  prevHash: '$prevHash',
  entryHash: '$entryHash',
  expiresAt: '$expiresAt',
  erased: { $literal: true },
}

/** A conversation with someone else's rows keeps the links theirs are verified by. */
async function purgeJournal(filter: Document) {
  for (;;) {
    const row = await journal().findOne(filter, { projection: { sessionId: 1 } })

    if (!row) return
    const sessionId = row.sessionId as string
    const others = await journal().findOne(
      { sessionId, erased: { $exists: false }, $nor: [filter] },
      { projection: { _id: 1 } },
    )

    if (others) await journal().updateMany({ sessionId, ...filter }, [{ $replaceWith: ERASED }])
    else await journal().deleteMany({ sessionId, $or: [filter, { erased: true }] })
  }
}

const left = (filter: Document) => journal().countDocuments(filter)

/**
 * A server that seals the journal keeps the rows, since sealed copies have their own retention:
 * what else the job erases goes, and `residue` holds it before the parent does.
 */
export function journalDomain(kind: Kind): Domain {
  return {
    name: `${kind}-journal`,
    kind,
    collections: ['agent_journal'],
    discover: async (target) => ({
      counts: { agent_journal: await left(filterFor(kind, target)) },
    }),
    effects: (target) =>
      sealed()
        ? []
        : [
            {
              key: `journal:${target.id}`,
              run: async () => {
                await purgeJournal(filterFor(kind, target))

                return !(await left(filterFor(kind, target)))
              },
            },
          ],
    erase: async () => {},
    residue: async (target) => ({ agent_journal: await left(filterFor(kind, target)) }),
    stale: async (target) => !sealed() && Boolean(await left(filterFor(kind, target))),
  }
}
