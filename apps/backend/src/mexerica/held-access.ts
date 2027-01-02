// What a Task reaches comes from the conversation above it (credentialSource). Leaving that
// conversation must not widen it, and an agent may not move it to where it would reach more.
import { dropOwnBypass, fullAccessSwitch, getSessionBypass } from '@/lib/agent/auto-mode/store'
import { normalizeCredentialAccess } from '@/lib/agent/credential-normalize'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { isBot, NOT_A_BOT } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { outsideTokenTeamScope } from '@/lib/identity/token-team-scope'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { choicesInForce, inheritConnectionPolicies } from './connection-policy-store'
import { legacyGmailAccount } from './gmail-accounts'
import { gmailAccountId, legacyGmailId } from './gmail-policy'
import { copyGrants, withinGrants } from './held-grants'
import { setKeptOnLeaving } from './leaving-parent'

import type { ConnectionPolicy } from './connection-policy'
import type { ConnectionPair } from './connection-policy-store'
import type { AgentConversation, AgentCredentialAccess } from '@/lib/agent/db'
import type { CredentialSource } from '@/lib/agent/db/credential-source'

type Choice = ConnectionPair & Pick<ConnectionPolicy, 'mode' | 'effects'>
type Kept = Pick<AgentConversation, 'credentialAccess' | 'mexericaGmailGrant' | 'heldFromBot'>

const choices = () => db().collection<Choice>('mexerica_connection_policies')

/** A private topic has no selection of its own, whatever its record says. */
const accessOf = (source: CredentialSource) =>
  source.botTopicOf ? noConversationCredentials(source.userId) : source.credentialAccess

/** The Gmail account the source uses, null for none; undefined where only the selection decides. */
async function gmailOf(source: CredentialSource): Promise<string | null | undefined> {
  const grant = source.mexericaGmailGrant
  const legacy =
    grant || !source.teamId ? undefined : await legacyGmailAccount(source.userId, source.teamId)

  if (!grant && !legacy) return undefined
  const providers = accessOf(source)?.personalCredentialIds

  return gmailAccountId(
    grant,
    !providers || providers.includes('gmail'),
    legacyGmailId(legacy, isBot(source) ? source.createdAt : undefined),
  )
}

/** Copied first and cleared after, so one that already left, released twice at once, is never open. */
async function copyChoices(source: CredentialSource, sessionId: string, teamId: string) {
  const botId = source.sessionId
  const kept = (await choicesInForce(teamId, botId)).map(({ connection }) => connection)

  for (let attempt = 1; ; attempt++)
    try {
      await inheritConnectionPolicies(teamId, botId, sessionId, source.userId)
      break
    } catch (error) {
      // The other release made the same rows first.
      if (!isDuplicateKey(error) || attempt === 3) throw error
    }
  await choices().deleteMany({ teamId, botId: sessionId, connection: { $nin: kept } })
}

/**
 * Copies onto a Task below `source` what is kept outside its record: the choices and grants, and
 * Full Access off when it runs without it. Unused until the Task leaves: it still follows `source`.
 */
async function copyHeld(source: CredentialSource, sessionId: string) {
  const { teamId, userId } = source

  if (!(await getSessionBypass(sessionId, userId))) await dropOwnBypass(sessionId, userId)
  if (!teamId) return
  await copyChoices(source, sessionId, teamId)
  await copyGrants(source, sessionId, { teamId, userId })
}

/** What to write in the update that takes a Task away from `source`. */
export async function heldFields(source: CredentialSource) {
  const gmail = await gmailOf(source)
  const kept: Kept = {
    credentialAccess: accessOf(source),
    mexericaGmailGrant:
      source.mexericaGmailGrant ??
      (gmail === undefined
        ? undefined
        : { ids: gmail ? [gmail] : [], activeId: gmail, revision: 1 }),
    heldFromBot:
      isBot(source) || source.wasBot ? source.sessionId : (source.botTopicOf ?? source.heldFromBot),
  }
  const has = Object.entries(kept).filter(([, value]) => value)
  const lacks = Object.entries(kept).filter(([, value]) => !value)

  // Never an empty operator, which older MongoDB refuses.
  return {
    ...(has.length ? { $set: Object.fromEntries(has) as Kept } : {}),
    ...(lacks.length
      ? { $unset: Object.fromEntries(lacks.map(([key]) => [key, '' as const])) }
      : {}),
  }
}

/** For a conversation about to hang from nothing: what it had there, or null when it had its own. */
async function heldAccess(sessionId: string) {
  const source = await credentialSourceOf(sessionId)

  if (!source || source.sessionId === sessionId) return null
  await copyHeld(source, sessionId)

  return heldFields(source)
}

// Looked up as a turn does, whoever asks for the move.
setKeptOnLeaving((sessionId) => outsideTokenTeamScope(() => heldAccess(sessionId)))

/** Before a Bot or topic is deleted, for the Tasks right below it; `heldFields` goes in the deletion. */
export async function keepForTasksOf(above: CredentialSource): Promise<void> {
  const { sessionId: parentSessionId, teamId, userId } = above
  const below = { ...NOT_A_BOT, teamId, userId, parentSessionId }
  const tasks = await agentConversations()
    .find(below, { projection: { sessionId: 1 } })
    .toArray()

  for (const { sessionId } of tasks) await copyHeld(above, sessionId)
}

/** Whether `next` selects nothing that `held` does not. */
export function withinAccess(
  next: AgentCredentialAccess | undefined,
  held: AgentCredentialAccess | undefined,
): boolean {
  const had = normalizeCredentialAccess(held)

  for (const [key, ids] of Object.entries(normalizeCredentialAccess(next))) {
    const flag = key === 'deviceIds' ? 'allDevices' : 'allCredentials'
    const own = had[key as keyof typeof had] as string[] | undefined

    // "All" leaves out the custom servers, which are always chosen one by one.
    if (key !== 'mcpServerIds') {
      if (held?.[flag]) continue
      if (next?.[flag]) return false
    }
    // Absent means the whole team's for the connectors that normalize to it.
    if (own && !ids?.every((id) => own.includes(id))) return false
  }

  // The team's identity is the narrower one: without it the person's own is used first.
  return (held?.teamIdentity ?? []).every((id) => next?.teamIdentity?.includes(id))
}

/** An absent choice is closed for some connections and open for others, so it only equals itself. */
function withinChoice(next: Choice | undefined, held: Choice | undefined): boolean {
  if (next?.mode === 'none' || held?.mode === 'all') return true
  if (!next || !held) return next === held

  return (
    next.mode === 'selected' &&
    held.mode === 'selected' &&
    next.effects.every((effect) => held.effects.includes(effect))
  )
}

async function withinChoices(next: CredentialSource, held: CredentialSource) {
  if (!held.teamId) return true
  const [there, here] = await Promise.all([
    choicesInForce(held.teamId, next.sessionId),
    choicesInForce(held.teamId, held.sessionId),
  ])

  return [...there, ...here].every(({ connection }) => {
    const of = (rows: typeof here) => rows.find((row) => row.connection === connection)

    return withinChoice(of(there), of(here))
  })
}

async function withinGmail(next: CredentialSource, held: CredentialSource) {
  const [there, here] = await Promise.all([gmailOf(next), gmailOf(held)])

  return there === null || there === here
}

/** Refuses an agent's move that would let the conversation reach more than it does where it is. */
export async function assertReachesNoMore(
  userId: string,
  sessionId: string,
  parentSessionId: string | null,
): Promise<void> {
  if (parentSessionId === null) return
  await outsideTokenTeamScope(() => reachesNoMore(userId, sessionId, parentSessionId))
}

async function reachesNoMore(userId: string, sessionId: string, parentSessionId: string) {
  const [held, next] = await Promise.all([
    credentialSourceOf(sessionId),
    credentialSourceOf(parentSessionId),
  ])

  // Whose they are is checked by the move itself. A Bot keeps its own wherever it is nested.
  if (held?.userId !== userId || next?.userId !== userId || held.sessionId === next.sessionId)
    return
  if (held.sessionId === sessionId && isBot(held)) return
  const within =
    withinAccess(accessOf(next), accessOf(held)) &&
    (await withinChoices(next, held)) &&
    (await withinGmail(next, held)) &&
    (await withinGrants(next, held)) &&
    (!(await fullAccessSwitch(parentSessionId, userId)) ||
      (await getSessionBypass(sessionId, userId)))

  if (!within)
    throw new AppError(
      403,
      'thread_gains_access',
      'This thread would reach more connections, computers or permissions there than it does now. Leave it where it is; its person can move it in the app.',
    )
}
