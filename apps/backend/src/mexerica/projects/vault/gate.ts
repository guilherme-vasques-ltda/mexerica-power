// What a conversation of a project gets from the Vault (MEP-2945), asked again at every call. It only
// takes away: an item has to be shared with the computer already. Anything it cannot read is an error,
// and then no item passes.
import { agentConversations } from '@/lib/agent/db/shared'
import { items as vaultItems } from '@/lib/vault'

import { askedByOwner } from '../../chrome-extension/asker'
import { mongoProjectStore } from '../store'

import { projectAbove } from './above'
import { choicesOf } from './store'

export type Turn = { userId: string; teamId: string; sessionId: string }
type Ref = { owner: string; item: string }

export type VaultGate = {
  /** Those of `refs` the project may use, in the same order. */
  items: (refs: Ref[]) => Promise<boolean[]>
  /** Those of `owners` the conversation may know have a Vault here. */
  owners: (owners: string[]) => Promise<string[]>
}

/** Whether the running turn is known to be this person's alone; a turn nobody recorded is not. */
async function askedAlone({ userId, sessionId }: Turn): Promise<boolean> {
  const conversation = await agentConversations().findOne(
    { sessionId },
    { projection: { mexericaChromeAsks: 1, 'claudeCodePreviewContext.activeTurnKey': 1 } },
  )
  const active = conversation?.claudeCodePreviewContext?.activeTurnKey

  return (
    active !== undefined &&
    (conversation?.mexericaChromeAsks ?? []).some(({ turnKey }) => turnKey === active) &&
    (await askedByOwner({ userId, sessionId }))
  )
}

/** Null outside any project, where nothing changes. */
export async function vaultGate(turn: Turn): Promise<VaultGate | null> {
  const projectId = await projectAbove(turn.sessionId, turn.teamId)

  if (projectId === null) return null
  const project = await mongoProjectStore.get(turn.teamId, projectId)
  const choices = async (owners: string[]): ReturnType<typeof choicesOf> =>
    project ? choicesOf(project, owners) : new Map<string, never>()

  return {
    async items(refs) {
      const rows = await choices([...new Set(refs.map((ref) => ref.owner))])
      const own = rows.get(turn.userId)?.items
      const names = refs.filter((ref) => ref.owner === turn.userId).map((ref) => ref.item)
      // Chosen for what this person asks; not once someone else wrote in the same turn.
      const chosen =
        own?.length && names.length && (await askedAlone(turn))
          ? await vaultItems()
              .find(
                { _id: { $in: own }, userId: turn.userId, name: { $in: names } },
                { projection: { name: 1 } },
              )
              .toArray()
          : []
      const open = new Set(chosen.map((item) => item.name))

      return refs.map(({ owner, item }) => {
        const row = rows.get(owner)

        if (!row) return false

        return row.items === undefined || (owner === turn.userId && open.has(item))
      })
    },
    async owners(owners) {
      const rows = await choices(owners)

      return owners.filter((id) => {
        const row = rows.get(id)

        return id === turn.userId || (row !== undefined && row.items === undefined)
      })
    },
  }
}
