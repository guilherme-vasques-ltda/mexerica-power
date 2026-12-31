// Linear's answers as the app receives them: lists without `nodes`, pages with a next cursor.
export type Nodes<T> = { nodes: T[] }
export type Page<T> = Nodes<T> & { pageInfo: { hasNextPage: boolean; endCursor: string | null } }

export const nextCursor = (page: Page<unknown>) =>
  page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null

export const paged = <T>(page: Page<T>) => ({ nodes: page.nodes, nextCursor: nextCursor(page) })

export type RawIssue = {
  id: string
  team: { id: string; key: string; name: string; visibility?: string }
  project: { id: string; name: string } | null
  labels: Nodes<{ id: string; name: string; color: string }>
} & Record<string, unknown>

export const teamView = <T extends { visibility?: string }>({ visibility: _, ...team }: T) => team

export const issueView = ({ labels, team, ...issue }: RawIssue) => ({
  ...issue,
  team: teamView(team),
  labels: labels.nodes,
})
