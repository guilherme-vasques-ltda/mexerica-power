// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { callJson } from './http.ts'

import type { AgentConversationsPage } from '../../src/api/agent-types.ts'

export type ConversationsScope = 'mine' | 'team' | 'shared'
export type ConversationsArchivedFilter = 'exclude' | 'only'
export type ConversationsSort = 'activity' | 'created' | 'archived'
export type ConversationsLifecycleFilter = 'active' | 'settled' | 'snoozed'

export type ListConversationsOptions = {
  cursor?: string
  limit?: number
  // Defaults to 'mine' backend-side — the viewer's own chats in this team.
  scope?: ConversationsScope
  /** Narrow team scope to one member's conversations. */
  ownerId?: string
  search?: string
  // Omitted = archived conversations list too (history); 'exclude' = sidebar.
  archived?: ConversationsArchivedFilter
  /** Per-viewer lifecycle filter (MEP-1385); omitted keeps every unarchived conversation. */
  lifecycle?: ConversationsLifecycleFilter
  taskCompletion?: boolean
  /** On a list without `lifecycle`: also say where that filter puts each row (`listedLifecycle`). */
  listedLifecycle?: boolean
  desktopFocused?: boolean
  /** Only says that the window is in use: nothing is listed. */
  focusOnly?: boolean
  sort?: ConversationsSort
  archivedStorage?: boolean
  /** The Inbox: only conversations waiting on the owner's decision, trigger runs included. */
  pendingDecision?: boolean
  includeOnboarding?: boolean
  /** Channels instead of agent conversations; lists never mix the two. */
  kind?: 'channel'
}

/**
 * teamId leads and is required — the backend rejects a listing without one, so
 * a caller that can't name the team has no question to ask.
 */
export async function listConversations(
  teamId: string,
  options?: ListConversationsOptions,
): Promise<AgentConversationsPage> {
  const params = new URLSearchParams({ teamId })

  if (options?.cursor) params.set('cursor', options.cursor)
  if (options?.limit) params.set('limit', String(options.limit))
  if (options?.scope) params.set('scope', options.scope)
  if (options?.ownerId) params.set('ownerId', options.ownerId)
  if (options?.search) params.set('search', options.search)
  if (options?.archived) params.set('archived', options.archived)
  if (options?.lifecycle) params.set('lifecycle', options.lifecycle)
  if (options?.lifecycle && options.taskCompletion === true) params.set('taskCompletion', 'true')
  if (options?.desktopFocused) params.set('desktopFocused', 'true')
  if (options?.focusOnly) params.set('focusOnly', 'true')
  if (options?.listedLifecycle) params.set('listedLifecycle', 'true')
  if (options?.sort) params.set('sort', options.sort)
  if (options?.sort === 'archived' && options.archivedStorage) params.set('archivedStorage', 'true')
  if (options?.pendingDecision) params.set('pendingDecision', 'true')
  if (options?.includeOnboarding) params.set('includeOnboarding', 'true')
  if (options?.kind) params.set('kind', options.kind)

  const route = `/agent/conversations?${String(params)}`

  return callJson<AgentConversationsPage>('GET', route, undefined, 12_000)
}
