// Automation permissions (MEP-1790): one row per automation and action. Taking one back deletes it,
// so the next check of a running turn already finds nothing.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { leftOutRuns, setupLeftOutIndexes } from './left-out'
import { MAX_PERMISSIONS, PERMISSION_KINDS } from './rule'

import type { AutomationAction } from './rule'
import type { ClientSession, Document } from 'mongodb'

export type AutomationPermission = AutomationAction & {
  _id: ObjectId
  triggerId: string
  teamId: string
  userId: string
  /** `permissionBasis` when the owner allowed it. */
  basis: string
  approvedAt: Date
}

export type PermissionScope = Pick<AutomationPermission, 'triggerId' | 'teamId' | 'userId'>

export const automationPermissions = <T extends Document = AutomationPermission>() =>
  db().collection<T>('mexerica_automation_permissions')

export async function setupAutomationPermissionIndexes(): Promise<void> {
  await automationPermissions().createIndex(
    { triggerId: 1, kind: 1, target: 1 },
    { name: 'automation_permission_action', unique: true },
  )
  await automationPermissions().createIndex({ teamId: 1 }, { name: 'automation_permission_team' })
  await automationPermissions().createIndex({ userId: 1 }, { name: 'automation_permission_user' })
  await automationPermissions().createIndex({ personalReadExpiresAt: 1 }, { expireAfterSeconds: 0 })
  await setupLeftOutIndexes()
}

export const listPermissions = ({ triggerId, teamId, userId }: PermissionScope) =>
  automationPermissions()
    .find({ triggerId, teamId, userId, kind: { $in: [...PERMISSION_KINDS] } })
    .sort({ approvedAt: 1 })
    .toArray()

/** Allows one action, or renews it for the automation as it is now. False when the list is full. */
export async function allowAction(
  { triggerId, teamId, userId }: PermissionScope,
  { kind, target }: AutomationAction,
  basis: string,
  now: Date,
): Promise<boolean> {
  const key = { triggerId, kind, target }
  const set = { $set: { teamId, userId, basis, approvedAt: now } }

  if ((await automationPermissions().updateOne(key, set)).matchedCount > 0) return true
  if (
    (await automationPermissions().countDocuments({
      triggerId,
      kind: { $in: [...PERMISSION_KINDS] },
    })) >= MAX_PERMISSIONS
  )
    return false
  await automationPermissions().updateOne(key, set, { upsert: true })

  return true
}

export async function removePermission(
  { triggerId, teamId, userId }: PermissionScope,
  id: string,
): Promise<void> {
  await automationPermissions().deleteOne({
    _id: new ObjectId(id),
    triggerId,
    teamId,
    userId,
    kind: { $in: [...PERMISSION_KINDS] },
  })
}

export const removeAutomationPermissions = (triggerId: string) =>
  Promise.all([
    automationPermissions().deleteMany({ triggerId }),
    leftOutRuns().deleteMany({ triggerId }),
  ])

/** Delete the private records in the same transaction as their routine. */
export const erasePrivateAutomationReads = (triggerId: string, session?: ClientSession) =>
  automationPermissions<Document>().deleteMany(
    { triggerId, kind: { $in: ['personal_read', 'personal_read_run', 'personal_read_report'] } },
    { session },
  )
