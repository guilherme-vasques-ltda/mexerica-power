// What a conversation of a project gets from the Vault (MEP-2945), asked again at every call. It only
// takes away: an item has to be shared with the computer already. Anything it cannot read is an error,
// and then no item passes.
import { items as vaultItems } from '@/lib/vault'

import { turnAsked } from '../../chrome-extension/turn-asked'
import { turnPeople } from '../../chrome-extension/turn-people'
import { mongoProjectStore } from '../store'
import { keptByApp } from '../../vault-kept'

import { projectAbove } from './above'
import { sharedIn } from './shared'
import { choicesOf } from './store'

import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { ProjectDoc } from '../schema'

export type Turn = { userId: string; teamId: string; sessionId: string }
type Ref = { owner: string; item: string }

export type VaultGate = {
  /** Those of `refs` the project may use, in the same order. */
  items: (refs: Ref[]) => Promise<boolean[]>
  /** Those of `owners` the conversation may know have a Vault here. */
  owners: (owners: string[]) => Promise<string[]>
}

const keyOf = (ref: Ref) => JSON.stringify([ref.owner, ref.item])

/** What the project's people share and everyone behind this turn may use. */
async function sharedRefs(
  project: ProjectDoc,
  turn: Turn,
  joining?: MessageMetadata,
): Promise<Map<string, Ref>> {
  const on = (await sharedIn(project)).filter((one) => one.on)
  const people = on.length > 0 ? await turnPeople(turn, joining) : null

  if (!people) return new Map()
  const reached = on.filter((one) => people.every((id) => one.reaches(id)))
  const docs = await vaultItems()
    .find({ _id: { $in: reached.map(({ item }) => item) } }, { projection: { userId: 1, name: 1 } })
    .toArray()

  return new Map(
    docs
      .filter(
        (doc) =>
          !keptByApp(doc.name) &&
          reached.some(({ item, owner }) => item === doc._id && owner === doc.userId),
      )
      .map((doc) => ({ owner: doc.userId, item: doc.name }))
      .map((ref) => [keyOf(ref), ref]),
  )
}

/** Whether an item passes because it is shared, whoever wrote: `joining` is about to. */
export async function passesShared(
  turn: Turn,
  ref: Ref,
  joining?: MessageMetadata,
): Promise<boolean> {
  const projectId = await projectAbove(turn.sessionId, turn.teamId)
  const project = projectId && (await mongoProjectStore.get(turn.teamId, projectId))

  return project ? (await sharedRefs(project, turn, joining)).has(keyOf(ref)) : false
}

/** Null outside any project, where nothing changes. */
export async function vaultGate(turn: Turn): Promise<VaultGate | null> {
  const projectId = await projectAbove(turn.sessionId, turn.teamId)

  if (projectId === null) return null
  const project = await mongoProjectStore.get(turn.teamId, projectId)
  const choices = async (owners: string[]): ReturnType<typeof choicesOf> =>
    project ? choicesOf(project, owners) : new Map<string, never>()

  const shared = async () => (project ? sharedRefs(project, turn) : new Map<string, Ref>())

  return {
    async items(refs) {
      const [rows, common] = await Promise.all([
        choices([...new Set(refs.map((ref) => ref.owner))]),
        shared(),
      ])
      const own = rows.get(turn.userId)?.items
      const names = refs.filter((ref) => ref.owner === turn.userId).map((ref) => ref.item)
      // Chosen for what this person asks; not once someone else wrote in the same turn.
      const chosen =
        own?.length && names.length && (await turnAsked(turn)).alone
          ? await vaultItems()
              .find(
                { _id: { $in: own }, userId: turn.userId, name: { $in: names } },
                { projection: { name: 1 } },
              )
              .toArray()
          : []
      const open = new Set(chosen.map((item) => item.name))

      return refs.map((ref) => {
        if (common.has(keyOf(ref))) return true
        const { owner, item } = ref
        const row = rows.get(owner)

        if (!row) return false

        return row.items === undefined || (owner === turn.userId && open.has(item))
      })
    },
    async owners(owners) {
      const [rows, common] = await Promise.all([choices(owners), shared()])
      const sharing = new Set([...common.values()].map(({ owner }) => owner))

      return owners.filter((id) => {
        if (sharing.has(id)) return true
        const row = rows.get(id)

        return id === turn.userId || (row !== undefined && row.items === undefined)
      })
    },
  }
}
