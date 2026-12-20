/** What the unified search lists: everything it finds, or one kind of it. */
export type SearchFilter = 'all' | 'bots' | 'tasks' | 'messages' | 'inbox'

export const SEARCH_FILTERS: readonly SearchFilter[] = ['all', 'bots', 'tasks', 'messages', 'inbox']

/** Whether a kind of result shows under the filter chosen. */
export const filterShows = (filter: SearchFilter, kind: Exclude<SearchFilter, 'all'>) =>
  filter === 'all' || filter === kind

/** The conversations a search found as the sidebar lists them: Bots and chats, then Tasks. */
export function splitSessions<T>(
  sessions: readonly T[],
  filter: SearchFilter,
  onBots: (session: T) => boolean,
) {
  const chats = filterShows(filter, 'bots') ? sessions.filter((session) => onBots(session)) : []
  const tasks = filterShows(filter, 'tasks') ? sessions.filter((session) => !onBots(session)) : []

  return { chats, tasks, ordered: [...chats, ...tasks] }
}
