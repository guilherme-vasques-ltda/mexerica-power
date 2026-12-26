// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { collection, countSteps, runSteps, sameId } from './steps'
import { manifests, savedManifest } from './store'

import type { Step } from './steps'
import type { Domain, Manifest, Target } from './types'
import type { ClientSession } from 'mongodb'

const name = 'team-chats'
const chats = 'agent_conversations'
const children = {
  agent_messages: 'sessionId',
  agent_events: 'conversationId',
  agent_resource_links: 'sessionId',
}
const teamId = ({ oid, id }: Target) => ({ $in: [oid, sameId(id)] })
const refs = (manifest?: Manifest | null) => (manifest?.refs?.sessions ?? []).map((ref) => ref.id!)

/** A pending domain (including immutable records) still needs the original session ids. */
export async function savedSessions(jobId?: string) {
  return jobId ? refs(await savedManifest(jobId, name)) : []
}

async function sessions(target: Target, known: string[], session?: ClientSession) {
  const mine = { teamId: teamId(target) }
  const rows = await collection(chats)
    .find(mine, { projection: { sessionId: 1 }, session })
    .toArray()
  const ids = new Set([
    ...known,
    ...rows
      .map((row) => row.sessionId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  ])

  // Do not claim unscoped children of a session now owned by a living team.
  if (ids.size) {
    const overlap = await collection(chats)
      .find(
        {
          sessionId: { $in: [...ids] },
          $nor: [mine],
        },
        { projection: { sessionId: 1 }, session },
      )
      .toArray()

    for (const row of overlap) ids.delete(row.sessionId)
  }

  return [...ids]
}

function steps(target: Target, ids: string[]): Step[] {
  const mine = { teamId: teamId(target) }

  return [
    ...Object.entries(children).map(([collection, field]) => ({
      collection,
      filter: { $or: [mine, { teamId: null, [field]: { $in: ids } }] },
    })),
    { collection: chats, filter: mine },
  ]
}

const sessionRefs = (ids: string[]) => ids.map((id) => ({ id }))

export const teamChats: Domain = {
  name,
  kind: 'team',
  collections: [...Object.keys(children), chats],
  async discover(target) {
    const ids = await sessions(target, await savedSessions(target.jobId))

    return { counts: await countSteps(steps(target, ids)), refs: { sessions: sessionRefs(ids) } }
  },
  async erase(target, manifest, session) {
    const known = new Set(refs(manifest))
    const ids = await sessions(target, [...known], session)

    // Record arrivals after discovery atomically with the deletion. A retry can still locate
    // orphaned children once the conversations themselves have gone.
    if (ids.some((id) => !known.has(id)))
      await manifests().updateOne(
        { jobId: target.jobId, domain: name },
        { $addToSet: { 'refs.sessions': { $each: sessionRefs(ids) } } },
        { session },
      )
    await runSteps(steps(target, ids), session)
  },
  async residue(target, manifest) {
    return countSteps(steps(target, await sessions(target, refs(manifest))))
  },
}
