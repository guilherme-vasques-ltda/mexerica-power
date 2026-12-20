// The AI run records (agent traces) of an erased team or account (MEP-1266). They are
// append-only logs that can be large, so they go outside the job's transaction, as an effect
// that confirms only once none is left; a record written later makes the domain found again.
import { db } from '@/lib/db'

import { sameId } from './steps'

import type { Domain, Kind, Target } from './types'
import type { Document } from 'mongodb'

const BATCH = 500
const events = () => db().collection<Document & { _id: string }>('agent_trace_events')
const payloads = () => db().collection('agent_trace_payloads')

const filterFor = (kind: Kind, target: Target): Document =>
  kind === 'team' ? { teamId: sameId(target.id) } : { userId: target.id }

/** Each record's payload chunks before the record, so a stop halfway leaves a record to find. */
export async function purgeTraces(filter: Document) {
  for (;;) {
    const rows = await events()
      .find(filter, { projection: { _id: 1 } })
      .limit(BATCH)
      .toArray()

    if (!rows.length) return
    const ids = rows.map((row) => row._id)

    await payloads().deleteMany({ eventId: { $in: ids } })
    await events().deleteMany({ _id: { $in: ids } })
  }
}

const left = (filter: Document) => events().countDocuments(filter)

/**
 * A team's records by its id; a person's by theirs, in any team. A run without either id, such
 * as a chunk whose record never landed, goes with the retention period instead.
 */
export function tracesDomain(kind: Kind): Domain {
  return {
    name: `${kind}-traces`,
    kind,
    collections: ['agent_trace_events', 'agent_trace_payloads'],
    discover: async (target) => ({
      counts: { agent_trace_events: await left(filterFor(kind, target)) },
    }),
    effects: (target) => [
      {
        key: `traces:${target.id}`,
        run: async () => {
          await purgeTraces(filterFor(kind, target))

          return !(await left(filterFor(kind, target)))
        },
      },
    ],
    erase: async () => {},
    residue: async (target) => ({ agent_trace_events: await left(filterFor(kind, target)) }),
    stale: async (target) => Boolean(await left(filterFor(kind, target))),
  }
}
