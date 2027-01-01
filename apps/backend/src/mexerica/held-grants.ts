// What a Task uses of its Bot's that is kept by the Bot's id, outside the selection: official
// accounts, packs, Calendly, Todoist and Linear. A tool only the Bot itself may use is not here.
import { isBot } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { personalCredentials } from '@/models'

import { stateOf } from './bot-packs/model'
import { botPacks, mongoPackStore } from './bot-packs/store'
import { botSourceOf } from './bot-topics/bot-source'
import { calendlyConnections } from './calendly/store'
import { DEFAULT_BOT, newBotsDefault } from './linear/connections'
import { linearGrants, linearKeys } from './linear/store'
import { LINEAR_VERBS } from './linear/types'
import { accountsOpenTo, keepAccounts } from './official-mcp/kept-accounts'
import { projectBotAbove } from './projects/bot-marker'
import { todoistConnections } from './todoist/store'

import type { PackStates } from './bot-packs/model'
import type { LinearVerb } from './linear/types'
import type { CredentialSource } from '@/lib/agent/db/credential-source'

type Scope = { teamId: string; userId: string }

const NARROWER = { always: 0, catalog: 1, off: 2 }

async function packsOf(source: CredentialSource): Promise<PackStates> {
  const root = source.botTopicOf ? await botSourceOf(source.sessionId) : source

  if (!root?.teamId) return {}
  const { sessionId: botId, teamId, userId: ownerId } = root

  return (await mongoPackStore.bot({ botId, teamId, ownerId })).states
}

/** Leaves `sessionId` with the packs and official accounts of `source`, once it hangs from nothing. */
export async function copyGrants(
  source: CredentialSource,
  sessionId: string,
  { teamId, userId }: Scope,
): Promise<void> {
  const states = await packsOf(source)

  await keepAccounts({ sessionId, teamId, userId }, await accountsOpenTo(source))
  if (Object.keys(states).length)
    await mongoPackStore.saveStates(
      { botId: sessionId, teamId, ownerId: userId },
      states,
      new Date(),
    )
  else await botPacks().deleteOne({ _id: sessionId })
}

async function withinAccounts(next: CredentialSource, held: CredentialSource) {
  const [there, here] = await Promise.all([accountsOpenTo(next), accountsOpenTo(held)])

  return !here || Boolean(there?.every((id) => here.includes(id)))
}

async function withinPacks(next: CredentialSource, held: CredentialSource) {
  const [there, here] = await Promise.all([packsOf(next), packsOf(held)])

  return Object.keys(here).every(
    (id) => NARROWER[stateOf(there, id)] >= NARROWER[stateOf(here, id)],
  )
}

/** Calendly and Todoist: what each Bot may do is on the account. */
async function withinAccountBots(next: CredentialSource, held: CredentialSource, scope: Scope) {
  const filter = { ...scope, 'bots.botId': next.sessionId }
  const options = { projection: { bots: 1 } }
  const rows = [
    ...(await calendlyConnections().find(filter, options).toArray()),
    ...(await todoistConnections().find(filter, options).toArray()),
  ]

  return rows.every(({ bots }) => {
    const of = ({ sessionId }: CredentialSource) =>
      bots.find(({ botId }) => botId === sessionId)?.effects ?? []

    return of(next).every((effect) => of(held).includes(effect))
  })
}

/** The person's own Linear accounts, also one no choice was ever made for. */
async function ownLinearAccounts({ teamId, userId }: Scope) {
  const [keys, signedIn] = await Promise.all([
    linearKeys()
      .find({ teamId, userId }, { projection: { _id: 1 } })
      .toArray(),
    personalCredentials()
      .find({ userId, provider: 'linear' }, { projection: { teamId: 1 } })
      .toArray(),
  ])

  return [
    ...keys.map(({ _id }) => `key:${_id.toHexString()}`),
    ...signedIn
      .filter((credential) => !credential.teamId || credential.teamId === teamId)
      .map(({ _id }) => `oauth:${_id.toHexString()}`),
  ]
}

/** The Bot whose Linear choices hold for `source`, as the updates read it; null once deleted. */
async function linearBotOf(source: CredentialSource) {
  if (isBot(source) || source.wasBot) return source
  const sessionId = source.botTopicOf ?? source.heldFromBot

  return sessionId
    ? agentConversations().findOne({ sessionId, userId: source.userId, teamId: source.teamId })
    : undefined
}

/** A Bot's verbs on each account; with no Bot at all, the selection alone decides. */
async function withinLinear(next: CredentialSource, held: CredentialSource, scope: Scope) {
  const [there, here, rows, own] = await Promise.all([
    linearBotOf(next),
    linearBotOf(held),
    linearGrants().find(scope).toArray(),
    ownLinearAccounts(scope),
  ])
  const verbs = (account: string, bot: typeof here): readonly LinearVerb[] => {
    if (bot === undefined) return LINEAR_VERBS
    if (!bot) return []
    const of = (id: string) => rows.find((row) => row.account === account && row.botId === id)
    const named = of(bot.sessionId)?.verbs

    // A Bot that was a project's own may only what was chosen for it by name.
    if (own.includes(account) && projectBotAbove(bot)) return named ?? []

    return named ?? of(DEFAULT_BOT)?.verbs ?? newBotsDefault()
  }

  return [...new Set([...rows.map(({ account }) => account), ...own])].every((account) =>
    verbs(account, there).every((verb) => verbs(account, here).includes(verb)),
  )
}

/** Whether what hangs from `next` is given nothing that what hangs from `held` is not. */
export async function withinGrants(next: CredentialSource, held: CredentialSource) {
  if (!held.teamId) return true
  const scope = { teamId: held.teamId, userId: held.userId }
  const all = await Promise.all([
    withinAccounts(next, held),
    withinPacks(next, held),
    withinAccountBots(next, held, scope),
    withinLinear(next, held, scope),
  ])

  return all.every(Boolean)
}
