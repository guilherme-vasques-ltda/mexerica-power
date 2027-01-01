// The two places the policy is enforced, both on the server so an app of any version obeys it:
// the skill store's write (a new team skill, or a member's change to one, is refused or held)
// and delivery (a held skill never runs and never reaches a Bot's context; a held change never
// replaces the approved version). Off with MEXERICA_SKILL_APPROVAL=false, which is the
// behaviour before this existed.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { dropKept, keepEdit } from './edits'
import { teamOfSkillScope } from './policy'
import { mongoSkillApprovalStore } from './store'

import type { HeldObject } from './edits'
import type { SkillApprovalStore } from './store'
import type { SkillObjectWrite } from '@/lib/agent/skill-store/service/types'

/** `appSession` is set only for a person signed in to the app, never for a CLI token or a task. */
type Actor = {
  userId: string | null
  source: string
  appSession?: boolean
  conversationId?: string | null
  restoredFrom?: number
}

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

const replayRefused = () =>
  new AppError(409, 'skill_mutation_already_finished', 'The skill change already finished')

export const skillEditBlocked = () =>
  new AppError(403, 'skill_edit_blocked', 'Only an administrator can change this team skill')

/**
 * Called for a skill new to a team store, before it is written. A personal skill and a global one
 * pass as before.
 */
export async function gateNewTeamSkill(scope: string, name: string, actor: Actor): Promise<void> {
  const teamId = teamOfSkillScope(scope)

  if (!teamId || !active.enabled()) return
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

/** A person's or a Bot's change to `name` waits for an administrator; a held GitHub update does not count. */
export async function changeAwaitsApproval(scope: string, name: string): Promise<boolean> {
  if (!teamOfSkillScope(scope) || !active.enabled()) return false
  const waiting = await active.store.waiting(scope, name)

  return Boolean(waiting?.edit) && waiting?.source !== 'import'
}

export const skillChangeWaiting = () =>
  new AppError(409, 'skill_change_waiting', 'A change to this skill is waiting for approval')

/**
 * An administrator signed in to the app, or the server's own admin routes. A Bot, a task and a
 * CLI token never count as one, whoever owns them.
 */
const decidesAlone = async (teamId: string, actor: Actor) =>
  actor.source === 'admin' ||
  (actor.appSession === true &&
    actor.source !== 'agent' &&
    !!actor.userId &&
    (await active.isAdmin(teamId, actor.userId)))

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

  if (isNew) await gateNewTeamSkill(scope, name, actor)
  const teamId = teamOfSkillScope(scope)

  if (isNew || !teamId || !active.enabled()) return null
  const policy = await active.store.policy(teamId)

  const waiting = await active.store.waiting(scope, name)

  if (waiting?.edit?.restoredFrom && !actor.restoredFrom) throw skillChangeWaiting()
  if (policy === 'allow' || (await decidesAlone(teamId, actor))) return null

  if (waiting && !waiting.edit) return null
  if (policy === 'block') throw skillEditBlocked()
  const { edit, saved, continued } = await keepEdit(
    scope,
    before,
    change.writes,
    change.removeKeys,
    waiting?.edit,
    waiting?.source === 'import' && actor.source === 'import',
  )

  // A conversation only shows an edit that is wholly its own: one that adds to what a person or
  // another conversation saved is reviewed in the queue.
  const ownConversation =
    actor.source === 'agent' && (!continued || waiting?.conversationId === actor.conversationId)

  await active.store.hold({
    scope,
    teamId,
    name,
    requestedBy: actor.userId,
    source: actor.source,
    requestedAt: new Date(),
    edit,
    ...(ownConversation && actor.conversationId && { conversationId: actor.conversationId }),
  })

  return saved
}

/**
 * `gateTeamSkillWrite` for the skill store's write, which describes it as a mutation. A GitHub
 * update, which names the files it replaces, never lands on a change that waits: it would erase it.
 */
export async function gateSkillMutation(
  mutation: { scope: string; skillName: string; beforeEtags: Record<string, string>; actor: Actor },
  writes: readonly SkillObjectWrite[],
  removeKeys: ReadonlySet<string>,
  options: { expectedEtags?: Record<string, string> } = {},
) {
  const { scope, skillName, beforeEtags, actor } = mutation

  if (
    options.expectedEtags &&
    actor.source === 'import' &&
    (await changeAwaitsApproval(scope, skillName))
  )
    throw skillChangeWaiting()

  return gateTeamSkillWrite(scope, skillName, beforeEtags, { writes, removeKeys }, actor)
}

/**
 * A change the store cannot keep aside: a delete, or a retry of a change already made. Under
 * hold or block only an administrator in the app makes it; a skill still waiting as new stays
 * its requester's to change.
 */
async function gateDirectChange(scope: string, name: string, actor: Actor): Promise<void> {
  const teamId = teamOfSkillScope(scope)

  if (!teamId || !active.enabled()) return
  if ((await active.store.policy(teamId)) === 'allow' || (await decidesAlone(teamId, actor))) return
  const waiting = await active.store.waiting(scope, name)

  if (!waiting || waiting.edit) throw skillEditBlocked()
}

export async function previousInstructions(scope: string, name: string, body?: Buffer) {
  if (!body || !teamOfSkillScope(scope) || !active.enabled()) return undefined
  const waiting = await active.store.waiting(scope, name)

  return waiting && !waiting.edit ? undefined : body
}

/** Called by the store before it deletes a skill or one of its files. */
export const gateSkillDelete = (mutation: { scope: string; skillName: string; actor: Actor }) =>
  gateDirectChange(mutation.scope, mutation.skillName, mutation.actor)

/**
 * Called by the store before it answers a retry with the result it kept: only who made the
 * change may retry it, and only while the policy still lets them make it.
 */
export async function gateSkillReplay(
  previous: { actorUserId: string | null; source: string },
  scope: string,
  name: string,
  actor: Actor,
): Promise<void> {
  if (previous.actorUserId !== actor.userId || previous.source !== actor.source)
    throw replayRefused()
  await gateDirectChange(scope, name, actor)
}

/** Discard held changes and their files after deletion, or only a restoration after deleting its entry. */
export async function forgetHeldSkill(
  scope: string,
  name: string,
  { restorationOnly = false }: { restorationOnly?: boolean } = {},
): Promise<void> {
  if (!teamOfSkillScope(scope)) return
  const waiting = await active.store.waiting(scope, name)

  if (!waiting || (restorationOnly && !waiting.edit?.restoredFrom)) return
  if (waiting.edit)
    await dropKept(
      scope,
      waiting.edit.changed.map((file) => file.key),
    )
  await active.store.release(scope, name)
}

/**
 * Names in `scope` waiting for approval as new skills; delivery, the Bot's skill list and the
 * team export leave them out. A held change is not here: its approved version keeps running.
 */
export async function heldSkillNames(scope: string): Promise<Set<string>> {
  if (!teamOfSkillScope(scope) || !active.enabled()) return new Set()

  return new Set(await active.store.newNames(scope))
}
