// What skill packs and skill links keep, for the registry.
import { db } from '@/lib/db'

import { sweepSkillNotices } from '../live-teams'
import { eraseAccountHeldEdits, eraseTeamHeldFiles } from '../skill-approval/erase'
import { SKILL_ALERTS_COLLECTION } from '../skill-alerts/store'
import { SKILL_TRIALS_COLLECTION } from '../skill-trial/store'
import { HELD_COLLECTION, POLICY_COLLECTION } from '../skill-approval/store'

import { escape, sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

/** A skill scope's own id prefix: the team's (`teams/<team>`) or one person's in any team. */
const teamScope = (teamId: string) => new RegExp(`^teams/${escape(teamId)}[/|]`, 'i')
const personScope = (userId: string) => new RegExp(`^teams/[^/|]+/users/${escape(userId)}[/|]`)

const PUBLIC_PACK = 'It holds only a public pack id and what its source repository showed'

export const SKILLS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_skill_pack_installs',
    holds: 'Which skill pack and commit each installed skill came from',
    exported: false,
    why: 'Skills travel in the ZIP without their pack record',
    eraseTeam: (teamId) =>
      collection('mexerica_skill_pack_installs').deleteMany({ _id: teamScope(teamId) }),
    eraseAccount: (userId) =>
      collection('mexerica_skill_pack_installs').deleteMany({ _id: personScope(userId) }),
  },
  {
    collection: 'mexerica_skill_pack_updates',
    holds: 'Pack updates waiting for a team or a person, and who saw them',
    exported: false,
    why: 'A notice of this server',
    eraseTeam: (teamId) =>
      collection('mexerica_skill_pack_updates').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: async (userId) => {
      await collection('mexerica_skill_pack_updates').deleteMany({ _id: personScope(userId) })
      await collection('mexerica_skill_pack_updates').updateMany(
        { $or: [{ userIds: userId }, { seenBy: userId }] },
        { $pull: { userIds: userId, seenBy: userId } } as never,
      )
    },
    sweep: sweepSkillNotices,
  },
  {
    collection: 'mexerica_skill_pack_reviews',
    holds: 'A pack install or update a person is reviewing',
    exported: false,
    why: 'A short-lived request',
    expiresWithin: '30 minutes',
  },
  {
    collection: 'mexerica_skill_pack_locks',
    holds: 'Which skills a pack write holds',
    exported: false,
    why: 'A short-lived lock',
    expiresWithin: 'its lease, 10 minutes',
  },
  {
    collection: 'mexerica_skill_pack_commits',
    holds: 'Which commits of each pack were offered',
    exported: false,
    why: 'A record of this server, not of a team',
    keptBecause: PUBLIC_PACK,
  },
  {
    collection: 'mexerica_skill_pack_checks',
    holds: "When each pack's source was last checked",
    exported: false,
    why: 'A record of this server, not of a team',
    keptBecause: PUBLIC_PACK,
  },
  {
    collection: SKILL_ALERTS_COLLECTION,
    holds:
      'Installed skills the check no longer passes, why, who was told and who decided what to do',
    exported: false,
    why: 'A notice of this server; the skills are checked again where they are imported',
    eraseTeam: (teamId) =>
      collection(SKILL_ALERTS_COLLECTION).deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: async (userId) => {
      await collection(SKILL_ALERTS_COLLECTION).deleteMany({ userId })
      await collection(SKILL_ALERTS_COLLECTION).updateMany({ seenBy: userId }, {
        $pull: { seenBy: userId },
      } as never)
      await collection(SKILL_ALERTS_COLLECTION).updateMany(
        { decidedBy: userId },
        { $set: { decidedBy: null } },
      )
    },
  },
  {
    collection: SKILL_TRIALS_COLLECTION,
    holds:
      'The newest test of each skill by a person: their three requests, the answers with and without the skill, which ones they marked right and how much of the plan was used',
    exported: false,
    why: 'A private test of one person, which they can run again',
    eraseTeam: (teamId) =>
      collection(SKILL_TRIALS_COLLECTION).deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection(SKILL_TRIALS_COLLECTION).deleteMany({ userId }),
  },
  {
    collection: 'mexerica_skill_links',
    holds: 'How each skill linked to GitHub takes new versions, and the newest one found',
    exported: false,
    why: 'Skills travel in the ZIP without their GitHub link',
    eraseTeam: (teamId) =>
      collection('mexerica_skill_links').deleteMany({ _id: teamScope(teamId) }),
    eraseAccount: (userId) =>
      collection('mexerica_skill_links').deleteMany({ _id: personScope(userId) }),
  },
  {
    collection: 'mexerica_skill_link_checks',
    holds: 'When each public GitHub source of linked skills was last checked',
    exported: false,
    why: 'A record of this server, not of a team',
    keptBecause: 'It holds only a public repository, branch and commit',
  },
  {
    collection: POLICY_COLLECTION,
    holds: 'Whether a team allows, holds for approval or blocks new team skills, and who set it',
    exported: false,
    why: 'A team setting the administrator sets again after an import',
    eraseTeam: (teamId) => collection(POLICY_COLLECTION).deleteMany({ _id: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      collection(POLICY_COLLECTION).updateMany(
        { updatedBy: userId },
        { $set: { updatedBy: null } },
      ),
  },
  {
    collection: HELD_COLLECTION,
    holds:
      'Team skills and changes waiting for an administrator, who saved each one, and the files of a waiting change',
    exported: false,
    why: 'Approved skills travel in the ZIP; a waiting one stays out and is saved again',
    eraseTeam: async (teamId) => {
      await eraseTeamHeldFiles(teamId)
      await collection(HELD_COLLECTION).deleteMany({ teamId: sameTeam(teamId) })
    },
    eraseAccount: async (userId) => {
      await eraseAccountHeldEdits(userId)
      await collection(HELD_COLLECTION).updateMany(
        { requestedBy: userId },
        { $set: { requestedBy: null } },
      )
    },
  },
]
