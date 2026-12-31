import type { TodoistAccount, TodoistState } from '../../../shared/mexerica/todoist'

/** The native Todoist card in Connectors and the composer's action use the same availability. */
export const todoistOffered = (state: TodoistState | null | undefined): state is TodoistState =>
  state?.available === true

export const todoistAccountLabel = (account: TodoistAccount) =>
  [account.name, account.email].filter(Boolean).join(' · ')

export const todoistEffects = (account: TodoistAccount, botId: string) =>
  account.bots.find((grant) => grant.botId === botId)?.effects ?? []

export const readsTodoist = (account: TodoistAccount, botId: string) =>
  todoistEffects(account, botId).includes('read')

export const permitsProject = (account: TodoistAccount, id: string) =>
  account.allProjects || account.projectIds.includes(id)

export const canReadProject = (account: TodoistAccount, botId: string, projectId: string) =>
  readsTodoist(account, botId) && permitsProject(account, projectId)

export function todoistDraftAction(state: TodoistState | null | undefined, botId: string) {
  if (!todoistOffered(state) || !state.openTasks || !state.draftAccess) return null
  if (!state.bots) return 'connect'
  if (!state.bots.accountKey || !state.bots.accessRevision) return null
  if (state.bots.status === 'reconnect') return 'reconnect'
  if (readsTodoist(state.bots, botId) && (state.bots.allProjects || state.bots.projectIds.length))
    return null

  return 'configure'
}
