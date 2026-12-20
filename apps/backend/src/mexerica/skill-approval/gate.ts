// The two places the policy is enforced, both on the server so an app of any version obeys it:
// the skill store's write (a new team skill, or a member's change to one, is refused or held)
// and delivery (a held skill never runs and never reaches a Bot's context; a held change never
// replaces the approved version). Off with MEXERICA_SKILL_APPROVAL=false, which is the
// behaviour before this existed.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { keepEdit } from './edits'
import { teamOfSkillScope } from './policy'
import { mongoSkillApprovalStore } from './store'

import type { HeldObject } from './edits'
import type { SkillApprovalStore } from './store'
import type { SkillObjectWrite } from '@/lib/agent/skill-store/service/types'

type Actor = { userId: string | null; source: string }

export type SkillApprovalDeps = {
  enabled: () => boolean
  store: SkillApprovalStore
  isAdmin: (teamId: string, userId: string) => Promise<boolean>
}

const defaults: SkillApprovalDeps = {
  enabled: () => config.mexericaSkillApproval.enabled,
  store: mongoSkillApprovalStore,
  isAdmin: async (teamId, userId) =>
    (await getTeamMembership(userId, teamId))?.role === 'ADMINISTRATOR',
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

export const skillEditBlocked = () =>
  new AppError(403, 'skill_edit_blocked', 'Only an administrator can change this team skill')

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

/** An administrator in the app, or the server's own admin routes; a Bot never counts as one. */
const decidesAlone = async (teamId: string, actor: Actor) =>
  actor.source === 'admin' ||
  (actor.source !== 'agent' && !!actor.userId && (await active.isAdmin(teamId, actor.userId)))

/**
 * Called by the store before it writes a skill, with the files it has now (`before`). A new
 * team skill goes through `gateNewTeamSkill`. A change to an approved one passes under
 * allow and for an administrator; otherwise block refuses it and require approval keeps it
 * aside, returning what it saved in place of the store's write. A skill still waiting as new
 * changes in place and is reviewed again.
 */
export async function gateTeamSkillWrite(
  scope: string,
  name: string,
  before: Record<string, string>,
  change: { writes: readonly SkillObjectWrite[]; removeKeys: ReadonlySet<string> },
  actor: Actor,
): Promise<HeldObject[] | null> {
  const isNew = Object.keys(before).length === 0

  if (isNew) await gateNewTeamSkill(scope, name, true, actor)
  const teamId = teamOfSkillScope(scope)

  if (isNew || !teamId || !active.enabled()) return null
  const policy = await active.store.policy(teamId)

  if (policy === 'allow' || (await decidesAlone(teamId, actor))) return null
  const waiting = (await active.store.held(scope)).find((skill) => skill.name === name)

  if (waiting && !waiting.edit) return null
  if (policy === 'block') throw skillEditBlocked()
  const { edit, saved } = await keepEdit(
    scope,
    before,
    change.writes,
    change.removeKeys,
    waiting?.edit,
  )

  await active.store.hold({
    scope,
    teamId,
    name,
    requestedBy: actor.userId,
    source: actor.source,
    requestedAt: new Date(),
    edit,
  })

  return saved
}

/** `gateTeamSkillWrite` for the skill store's write, which describes it as a mutation. */
export const gateSkillMutation = (
  mutation: { scope: string; skillName: string; beforeEtags: Record<string, string>; actor: Actor },
  writes: readonly SkillObjectWrite[],
  removeKeys: ReadonlySet<string>,
) =>
  gateTeamSkillWrite(
    mutation.scope,
    mutation.skillName,
    mutation.beforeEtags,
    { writes, removeKeys },
    mutation.actor,
  )

/**
 * Names in `scope` waiting for approval as new skills; delivery and the Bot's skill list leave
 * them out. A held change is not here: its approved version keeps running.
 */
export async function heldSkillNames(scope: string): Promise<Set<string>> {
  if (!teamOfSkillScope(scope) || !active.enabled()) return new Set()

  return new Set(
    (await active.store.held(scope)).filter((skill) => !skill.edit).map((skill) => skill.name),
  )
}
