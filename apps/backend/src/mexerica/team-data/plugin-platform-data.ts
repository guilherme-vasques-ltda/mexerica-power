import { db } from '@/lib/db'

import { COLLECTION, pluginStore } from '../plugins/platform/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

/** What may leave with a team: the team's own switches, never approvals, grants or consents. */
export type PortableInstance = {
  pluginId: string
  instanceId: string
  declarationVersion: string
}

export async function portableInstances(teamId: string): Promise<PortableInstance[]> {
  return (await pluginStore.forTeam(teamId))
    .filter((row) => row.subjectKind === 'team')
    .map((row) => ({
      pluginId: row.pluginId,
      instanceId: row.instanceId,
      declarationVersion: row.declaration.version,
    }))
}

/** A restored instance is inactive and carries no approval, denial, consent or fingerprint match. */
export const restoredRow = (teamId: string, item: PortableInstance) =>
  ({
    teamId,
    pluginId: item.pluginId,
    instanceId: item.instanceId,
    subjectKind: 'team',
    subjectId: teamId,
    declaration: { version: item.declarationVersion, fingerprint: 'restored' },
  }) satisfies Parameters<typeof pluginStore.create>[0]

export const PLUGIN_PLATFORM_DATA: TeamDataEntry[] = [
  {
    collection: COLLECTION,
    holds:
      'Which plugins a team switched on, who granted them to a person, Bot or channel, the approved declaration and limited consents',
    exported: false,
    why: 'Approvals and grants are tied to this server’s members and Bots; a restored plugin starts inactive and is approved again',
    eraseTeam: (teamId) =>
      db()
        .collection(COLLECTION)
        .deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => db().collection(COLLECTION).deleteMany({ ownerUserId: userId }),
  },
]
