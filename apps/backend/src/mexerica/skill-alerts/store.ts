// Installed skills that the check no longer passes: which version, why, and what the person chose.
import { db } from '@/lib/db'
import { getTeamMembership } from '@/lib/identity'
import { logEvent } from '@/lib/observability'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import type { ScanFailure, SkillScan } from '../skill-validation/scan'

export const SKILL_ALERTS_COLLECTION = 'mexerica_skill_alerts'

export type SkillDecision = 'keep' | 'stop'
export type SkillFinding = {
  name: string
  /** The exact files the finding and the decision are about. */
  digest: string
  reason: ScanFailure['reason']
  /** Harmful for certain: Agents no longer get it, and nobody can turn it back on. */
  stopped: boolean
}
export type SkillAlert = SkillFinding & {
  _id: string
  scope: string
  teamId: string
  /** Whose personal skill it is; null for a team skill, which administrators decide on. */
  userId: string | null
  foundAt: Date
  seenBy: string[]
  decision: SkillDecision | null
  decidedBy: string | null
}

const alerts = () => db().collection<SkillAlert>(SKILL_ALERTS_COLLECTION)
const alertId = (scope: string, name: string) => `${scope}|${name}`

export const scopeAlerts = (scope: string) => alerts().find({ scope }).toArray()

/** Keeps the alert of a finding. Other files or another reason ask the person again. */
async function raise(scope: string, finding: SkillFinding) {
  const [, teamId, userId = null] = /^teams\/([^/]+)(?:\/users\/([^/]+))?$/u.exec(scope) ?? []

  if (!teamId) return
  const _id = alertId(scope, finding.name)
  const { digest, reason } = finding

  try {
    await alerts().replaceOne(
      { _id, $or: [{ digest: { $ne: digest } }, { reason: { $ne: reason } }] },
      {
        ...finding,
        scope,
        teamId,
        userId,
        foundAt: new Date(),
        seenBy: [],
        decision: null,
        decidedBy: null,
      },
      { upsert: true },
    )
  } catch (error) {
    // The same alert is already there, from another request.
    if (!isDuplicateKey(error)) throw error
  }
}

/** Brings the alerts of a scope in line with what a check of it found. */
export async function recordFindings(
  scope: string,
  known: readonly SkillAlert[],
  found: readonly SkillFinding[],
  cleared: (name: string) => boolean,
) {
  const same = (a: SkillFinding, b: SkillFinding) =>
    a.name === b.name && a.digest === b.digest && a.reason === b.reason

  // "Stop using" is about these files, whatever else is found in them later.
  const settled = (alert: SkillAlert, { name, digest, stopped }: SkillFinding) =>
    alert.name === name && alert.digest === digest && alert.decision === 'stop' && !stopped

  for (const finding of found)
    if (!known.some((alert) => same(alert, finding) || settled(alert, finding)))
      await raise(scope, finding)
  for (const { _id, name, digest } of known)
    if (cleared(name)) await alerts().deleteOne({ _id, digest })
}

/** False when the skill changed or can no longer be decided on. */
export async function decideAlert(
  scope: string,
  { name, digest, decision }: { name: string; digest: string; decision: SkillDecision },
  userId: string,
) {
  const { matchedCount } = await alerts().updateOne(
    { _id: alertId(scope, name), digest, stopped: false },
    { $set: { decision, decidedBy: userId } },
  )

  return matchedCount > 0
}

/**
 * A person installed a skill after reading what the check found, so nobody asks them again. In a
 * team only an administrator's word settles it: for anyone else the alert waits for one.
 */
export async function recordAccepted(
  scope: string,
  name: string,
  scan: SkillScan & { digest: string },
  userId: string | null,
) {
  if (scan.outcome === 'pass') return
  const { digest, reason } = scan
  const [, teamId = '', personal] = /^teams\/([^/]+)(\/users\/)?/u.exec(scope) ?? []

  try {
    await raise(scope, { name, digest, reason, stopped: false })
    if (!userId) return
    if (personal || (await getTeamMembership(userId, teamId))?.role === 'ADMINISTRATOR')
      await decideAlert(scope, { name, digest, decision: 'keep' }, userId)
  } catch (error) {
    // The skill is saved; at worst the person is asked once more.
    logEvent('error', 'skills.alerts.not_saved', { error: String(error) })
  }
}

/** What this person has not been told: their own skills, and those of the teams they administer. */
export const unseenAlerts = (userId: string, administered: string[]) =>
  alerts()
    .find({
      seenBy: { $ne: userId },
      decision: null,
      $or: [{ userId }, { userId: null, teamId: { $in: administered } }],
    })
    .limit(100)
    .toArray()

export async function markAlertsSeen(userId: string, seen: { id: string; digest: string }[]) {
  await alerts().bulkWrite(
    seen.map(({ id, digest }) => ({
      updateOne: { filter: { _id: id, digest }, update: { $addToSet: { seenBy: userId } } },
    })),
  )
}
