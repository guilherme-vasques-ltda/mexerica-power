import { randomUUID } from 'node:crypto'

import { createBot } from '@/lib/agent/bots'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'

import { openedWithChrome } from './chrome-extension/model-lock'
import { inheritConnectionPolicies } from './connection-policy-store'
import { copyGrants } from './held-grants'
import { keepAccounts } from './official-mcp/kept-accounts'
import { projectIdOf } from './projects/github-scope'
import { holdToProject } from './projects/held-limit'
import { reservedObserver } from './reserved-bots/caller'

import type { NewBot } from '@/lib/agent/bots'
import type { AgentCredentialAccess } from '@/lib/agent/db'
import type { CredentialSource } from '@/lib/agent/db/credential-source'

/**
 * What the maker has outside its selection: its choices for each connection, packs and accounts,
 * and the project that limits the repositories of `agentId`, the conversation the agent works in.
 */
async function passOn(
  maker: CredentialSource,
  agentId: string,
  sessionId: string,
  userId: string,
  teamId: string,
) {
  await inheritConnectionPolicies(teamId, maker.sessionId, sessionId, userId)
  await copyGrants(maker, sessionId, { teamId, userId })
  const project = await projectIdOf(agentId)

  if (project) await holdToProject({ sessionId, teamId, userId, projectId: project.projectId })
}

/** A Bot an agent makes starts with that agent's connection choices and project limit. */
export async function createBotFromMaker(
  maker: CredentialSource | null | undefined,
  userId: string,
  teamId: string,
  bypass: boolean,
  bot: NewBot,
  agentId = maker?.sessionId ?? '',
) {
  const sessionId = randomUUID()

  if (maker) await passOn(maker, agentId, sessionId, userId, teamId)

  return createBot(userId, teamId, bypass, bot, sessionId)
}

/**
 * What an agent has to pass on: the selection of the conversation its credential was made for.
 * When that is not this person's in this team it is empty, not left out: some connectors read a
 * missing selection as the whole team's.
 */
async function makerOf(caller: string, userId: string, teamId: string) {
  const source = caller ? await credentialSourceOf(caller) : null
  const maker = source?.userId === userId && source.teamId === teamId ? source : null

  return {
    maker,
    credentialAccess: maker ? maker.credentialAccess : noConversationCredentials(userId),
  }
}

/** "+" on Bots, for whoever calls: a person's Bot gets the default selection, an agent's its own. */
export async function createBotForCaller(
  c: Parameters<typeof reservedObserver>[0],
  teamId: string,
  bot: NewBot,
) {
  const userId = c.get('userId')
  const caller = reservedObserver(c)

  if (caller === null) return createBot(userId, teamId, true, bot)
  const { maker, credentialAccess = null } = await makerOf(caller, userId, teamId)

  return createBotFromMaker(maker, userId, teamId, false, { ...bot, credentialAccess }, caller)
}

/**
 * The selection a conversation starts with when an agent opens it, its connection choices copied
 * first; null when a person does, who chooses their own. `caller` is as `reservedObserver` says.
 */
export async function openedByAgent(
  caller: string | null,
  conversation: { sessionId: string; userId: string; teamId: string },
): Promise<{ credentialAccess: AgentCredentialAccess | undefined } | null> {
  if (caller === null) return null
  const { sessionId, userId, teamId } = conversation
  const { maker, credentialAccess } = await makerOf(caller, userId, teamId)

  await openedWithChrome(sessionId, caller)
  if (maker) await passOn(maker, caller, sessionId, userId, teamId)
  else await keepAccounts(conversation, [])

  return { credentialAccess }
}
