// The two places the policy is enforced, both on the server so an app of any version obeys it:
// the skill store's write (a new team skill is refused or held) and delivery (a held skill
// never runs and never reaches a Bot's context). Off with MEXERICA_SKILL_APPROVAL=false,
// which is the behaviour before this existed.
import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { teamOfSkillScope } from './policy'
import { mongoSkillApprovalStore } from './store'

import type { SkillApprovalStore } from './store'

type Actor = { userId: string | null; source: string }

export type SkillApprovalDeps = { enabled: () => boolean; store: SkillApprovalStore }

const defaults: SkillApprovalDeps = {
  enabled: () => config.mexericaSkillApproval.enabled,
  store: mongoSkillApprovalStore,
}
let active = defaults

export const skillApprovalEnabled = () => active.enabled()
export const skillApprovalStore = () => active.store

/** Swaps the flag and store for one test file; returns the restore. */
export function useSkillApproval(deps: Partial<SkillApprovalDeps>): () => void {
  active = { ...defaults, ...deps }

  return () => {
    active = defaults
  }
}

export const skillPolicyBlocked = () =>
  new AppError(403, 'skill_policy_blocked', 'This team does not accept new skills')

/**
 * Called by the store before it writes a skill. Only a skill new to a team store is subject:
 * a change to one that exists, a personal skill and a global one pass as before.
 */
export async function gateNewTeamSkill(
  scope: string,
  name: string,
  isNew: boolean,
  actor: Actor,
): Promise<void> {
  const teamId = teamOfSkillScope(scope)

  if (!isNew || !teamId || !active.enabled()) return
  const policy = await active.store.policy(teamId)

  if (policy === 'block') throw skillPolicyBlocked()
  if (policy === 'allow') return active.store.release(scope, name)
  await active.store.hold({
    scope,
    teamId,
    name,
    requestedBy: actor.userId,
    source: actor.source,
    requestedAt: new Date(),
  })
}

/** Names in `scope` waiting for approval; delivery and the Bot's skill list leave them out. */
export async function heldSkillNames(scope: string): Promise<Set<string>> {
  if (!teamOfSkillScope(scope) || !active.enabled()) return new Set()

  return new Set((await active.store.held(scope)).map((skill) => skill.name))
}
