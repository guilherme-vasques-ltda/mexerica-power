// Where each team's policy and its held skills live.
import { db } from '@/lib/db'

import { DEFAULT_SKILL_POLICY, isSkillPolicy } from './policy'

import type { HeldSkill, SkillPolicy } from './policy'

export const POLICY_COLLECTION = 'mexerica_skill_approval_policies'
export const HELD_COLLECTION = 'mexerica_skill_approvals'

const MAX_HELD = 200

type PolicyDoc = { _id: string; policy: SkillPolicy; updatedBy: string | null; updatedAt: Date }
type HeldDoc = HeldSkill & { _id: string }

export type SkillApprovalStore = {
  policy(teamId: string): Promise<SkillPolicy>
  setPolicy(teamId: string, policy: SkillPolicy, userId: string): Promise<void>
  hold(skill: HeldSkill): Promise<void>
  release(scope: string, name: string): Promise<void>
  /** The queue, oldest first and one page long; it never decides what is held. */
  held(scope: string): Promise<HeldSkill[]>
  /** The skill named `name` waiting in `scope`, read by name so no page leaves it out. */
  waiting(scope: string, name: string): Promise<HeldSkill | null>
  /** Every name in `scope` waiting as a new skill, with no page limit. */
  newNames(scope: string): Promise<string[]>
  /** Every skill waiting in a team, or saved by one person, with no page limit. */
  heldBy(filter: { teamId: string } | { requestedBy: string }): Promise<HeldSkill[]>
}

const heldId = (scope: string, name: string) => `${scope}|${name}`
const policies = () => db().collection<PolicyDoc>(POLICY_COLLECTION)
const heldSkills = () => db().collection<HeldDoc>(HELD_COLLECTION)

export const mongoSkillApprovalStore: SkillApprovalStore = {
  async policy(teamId) {
    const [doc] = await policies()
      .aggregate<PolicyDoc>([{ $match: { _id: teamId } }, { $limit: 1 }])
      .toArray()

    return isSkillPolicy(doc?.policy) ? doc.policy : DEFAULT_SKILL_POLICY
  },
  async setPolicy(teamId, policy, userId) {
    await policies().updateOne(
      { _id: teamId },
      { $set: { policy, updatedBy: userId, updatedAt: new Date() } },
      { upsert: true },
    )
  },
  async hold(skill) {
    await heldSkills().replaceOne({ _id: heldId(skill.scope, skill.name) }, skill, {
      upsert: true,
    })
  },
  async release(scope, name) {
    await heldSkills().deleteOne({ _id: heldId(scope, name) })
  },
  async held(scope) {
    return (
      await heldSkills()
        .aggregate<HeldDoc>([
          { $match: { scope } },
          { $sort: { requestedAt: 1 } },
          { $limit: MAX_HELD },
        ])
        .toArray()
    ).map(({ _id, ...skill }) => skill)
  },
  async waiting(scope, name) {
    const [doc] = await heldSkills()
      .aggregate<HeldDoc>([{ $match: { _id: heldId(scope, name) } }, { $limit: 1 }])
      .toArray()

    if (!doc) return null
    const { _id, ...skill } = doc

    return skill
  },
  async newNames(scope) {
    return (
      await heldSkills()
        .aggregate<{ name: string }>([
          { $match: { scope, edit: null } },
          { $project: { _id: 0, name: 1 } },
        ])
        .toArray()
    ).map(({ name }) => name)
  },
  async heldBy(filter) {
    return (
      await heldSkills()
        .aggregate<HeldDoc>([{ $match: filter }])
        .toArray()
    ).map(({ _id, ...skill }) => skill)
  },
}

/** For tests and the routes' own tests: the same contract in memory. */
export function memorySkillApprovalStore(): SkillApprovalStore & {
  policies: Map<string, SkillPolicy>
  skills: Map<string, HeldSkill>
} {
  const policiesByTeam = new Map<string, SkillPolicy>()
  const skills = new Map<string, HeldSkill>()

  return {
    policies: policiesByTeam,
    skills,
    policy: async (teamId) => policiesByTeam.get(teamId) ?? DEFAULT_SKILL_POLICY,
    setPolicy: async (teamId, policy) => {
      policiesByTeam.set(teamId, policy)
    },
    hold: async (skill) => {
      skills.set(heldId(skill.scope, skill.name), skill)
    },
    release: async (scope, name) => {
      skills.delete(heldId(scope, name))
    },
    held: async (scope) =>
      [...skills.values()]
        .filter((skill) => skill.scope === scope)
        .sort((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime()),
    waiting: async (scope, name) => skills.get(heldId(scope, name)) ?? null,
    newNames: async (scope) =>
      [...skills.values()]
        .filter((skill) => skill.scope === scope && !skill.edit)
        .map((skill) => skill.name),
    heldBy: async (filter) =>
      [...skills.values()].filter((skill) =>
        'teamId' in filter
          ? skill.teamId === filter.teamId
          : skill.requestedBy === filter.requestedBy,
      ),
  }
}
