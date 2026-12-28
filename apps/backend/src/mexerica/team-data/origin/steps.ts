// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A domain made of exact filters: each step deletes the rows its filter matches, or pulls the
// target's entries out of a document that must stay (MEP-183). Nothing widens a filter.
import { db } from '@/lib/db'

import { sameTeam } from '../sign-in-erasure'

import type { Domain, Kind, Manifest, Target } from './types'
import type { ClientSession, Document } from 'mongodb'

export type Step = {
  collection: string
  filter: Document
  /** Removes these array entries instead of the document. */
  pull?: Document
}

export const collection = (name: string) => db().collection(name)

/** A team id in a string field: the same ObjectId in any letter case, and nothing longer. */
export const sameId = sameTeam

export const idsOf = async (name: string, filter: Document, field = '_id') => {
  const cursor = collection(name).find(filter, { projection: { [field]: 1 } })

  return (await cursor.toArray()).flatMap((row) => (row[field] as unknown) ?? [])
}

export async function countSteps(steps: Step[]) {
  const counts: Record<string, number> = {}

  for (const step of steps)
    counts[step.collection] =
      (counts[step.collection] ?? 0) +
      (await collection(step.collection).countDocuments(step.filter))

  return counts
}

export async function runSteps(steps: Step[], session: ClientSession) {
  for (const step of steps) {
    if (step.pull)
      await collection(step.collection).updateMany(step.filter, { $pull: step.pull }, { session })
    else await collection(step.collection).deleteMany(step.filter, { session })
  }
}

export function stepsDomain(
  name: string,
  kind: Kind,
  collections: readonly string[],
  steps: (target: Target, manifest?: Manifest) => Promise<Step[]> | Step[],
  extra: Pick<Domain, 'block' | 'effects'> & {
    refs?: (target: Target) => Promise<Manifest['refs']>
  } = {},
): Domain {
  const { refs, ...rest } = extra

  return {
    name,
    kind,
    collections,
    discover: async (target): Promise<Manifest> => ({
      counts: await countSteps(await steps(target)),
      ...(refs ? { refs: await refs(target) } : {}),
    }),
    erase: async (target, manifest, session) => runSteps(await steps(target, manifest), session),
    residue: async (target, manifest) => countSteps(await steps(target, manifest)),
    ...rest,
  }
}
