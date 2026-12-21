import { db } from '@/lib/db'
import { escapeRegExp } from '@/lib/identity/shared'

import {
  ACTIVITY_COLLECTION,
  ACTIVITY_RETENTION_DAYS,
  opaqueActor,
} from '../plugins/platform/activity'
import { VALUES_COLLECTION } from '../plugins/platform/context'
import { OWNER_MARK } from '../plugins/platform/context-model'
import { COLLECTION, pluginStore } from '../plugins/platform/store'
import { DEDUPE_RETENTION_MS, WORK_COLLECTION } from '../plugins/platform/work'

import { sameTeam } from './sign-in-erasure'

import type { InstanceRow } from '../plugins/platform/store'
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
      'Which plugins a team switched on, who granted them to a person, Bot or channel, the approved declaration and the consents, which go with the person who gave them',
    exported: false,
    why: 'Approvals and grants are tied to this server’s members and Bots; a restored plugin starts inactive and is approved again',
    eraseTeam: (teamId) =>
      db()
        .collection(COLLECTION)
        .deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: async (userId) => {
      const rows = db().collection<InstanceRow>(COLLECTION)

      await rows.updateMany(
        { 'consents.by': userId },
        { $pull: { consents: { by: userId } }, $inc: { revision: 1 } },
      )

      return rows.deleteMany({ ownerUserId: userId })
    },
  },
  {
    collection: VALUES_COLLECTION,
    holds:
      'What a plugin stores for a team or, for a personal or Bot instance, for its owner: settings, data, and credentials sealed with the server key',
    exported: false,
    why: 'Plugin data may hold private content and sealed credentials tied to this server’s key; a restored plugin starts empty and its accounts are reconnected',
    eraseTeam: (teamId) =>
      db()
        .collection(VALUES_COLLECTION)
        .deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      db()
        .collection(VALUES_COLLECTION)
        .deleteMany({ instanceId: { $regex: `${escapeRegExp(`${OWNER_MARK}${userId}`)}$` } }),
  },
  {
    collection: ACTIVITY_COLLECTION,
    holds:
      'A closed log of plugin operations: opaque actor, operation, revision, enumerated reason and time; never parameters, messages, addresses or values',
    exported: false,
    why: 'The log describes this server’s members only through an opaque digest, so it does not travel with the team',
    eraseTeam: (teamId) =>
      db()
        .collection(ACTIVITY_COLLECTION)
        .deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      db()
        .collection(ACTIVITY_COLLECTION)
        .deleteMany({ actor: opaqueActor(userId) }),
    expiresWithin: `${ACTIVITY_RETENTION_DAYS} days`,
  },
  {
    collection: WORK_COLLECTION,
    holds:
      'Scheduled plugin jobs with their lease and retry state, short-lived keys that stop a repeated event or run, and single-use effect approvals bound to a holder',
    exported: false,
    why: 'Live jobs and leases belong to this server’s running processes and never travel; a restored plugin is inactive and schedules again when switched on',
    eraseTeam: (teamId) =>
      db()
        .collection(WORK_COLLECTION)
        .deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      db().collection(WORK_COLLECTION).deleteMany({ kind: 'approval', 'binding.holderId': userId }),
    expiresWithin: `${DEDUPE_RETENTION_MS / 3_600_000} hours`,
  },
]
