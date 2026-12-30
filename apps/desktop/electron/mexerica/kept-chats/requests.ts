import { listConversations } from '../../agent/conversations-list'
import { getConversation } from '../../agent/conversations'
import { listTeams } from '../../atlas/teams'

import { confirmLater, dropChat, keepChat, keepListing, keepOnlyTeams } from './keep'
import { keptAccount } from './session'

/** The three requests whose answers are kept: each goes out as before, and is kept on its way. */
export async function listTeamsKept(): ReturnType<typeof listTeams> {
  const account = await keptAccount()
  const teams = await listTeams()

  keepOnlyTeams(
    account,
    teams.map((team) => team.id),
  )

  return teams
}

export async function listConversationsKept(
  ...[teamId, options]: Parameters<typeof listConversations>
): ReturnType<typeof listConversations> {
  const account = await keptAccount()

  try {
    const page = await listConversations(teamId, options)

    keepListing(account, teamId, options, page)

    return page
  } catch (error) {
    confirmLater(account)
    throw error
  }
}

export async function getConversationKept(
  ...[sessionId, teamId, options]: Parameters<typeof getConversation>
): ReturnType<typeof getConversation> {
  const account = await keptAccount()

  try {
    const detail = await getConversation(sessionId, teamId, options)

    keepChat(account, teamId, options, detail)

    return detail
  } catch (error) {
    dropChat(account, sessionId, error)
    throw error
  }
}
