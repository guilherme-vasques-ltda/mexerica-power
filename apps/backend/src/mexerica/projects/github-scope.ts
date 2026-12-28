// Which GitHub repositories a conversation in a project may reach with the team's installation:
// only the ones the project lists for its Bots. A conversation outside any project is not limited
// here.
import { getConversationBySessionId } from '@/lib/agent/db'
import { getInstallationToken, listInstallationRepositories } from '@/lib/byos/github'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'

import { canSeeProject } from './access'
import { projectLimitOf } from './held-limit'
import { reposForBots } from './schema'
import { mongoProjectStore } from './store'

import type { InstallationTokenLimit } from '@/lib/byos/github'
import type { Context } from 'hono'

export type GithubScope = {
  projectId: string
  /** `owner/name` in lower case. Empty reaches nothing. */
  repositories: ReadonlySet<string>
}

/**
 * The project a conversation works for: its own, or the nearest one above it, so a Task a Bot
 * opens never reaches more than the Bot. Only the same owner's ancestors count, as with
 * credentials.
 */
export async function projectIdOf(sessionId: string) {
  const seen = new Set<string>()
  let current = await getConversationBySessionId(sessionId)

  while (current && !seen.has(current.sessionId)) {
    const { teamId, userId, parentSessionId, mexericaProjectId } = current
    const projectId = mexericaProjectId ?? (await projectLimitOf(current.sessionId))

    if (teamId && projectId) return { teamId, userId, projectId }
    seen.add(current.sessionId)
    const parent = parentSessionId ? await getConversationBySessionId(parentSessionId) : null

    current = parent && parent.userId === userId && parent.teamId === teamId ? parent : null
  }

  return null
}

/**
 * The limit on this conversation, or null when it belongs to no project. A project that is gone,
 * or that its owner no longer sees, reaches nothing: losing it must never widen the access.
 */
export async function githubScopeOf(sessionId: string | undefined): Promise<GithubScope | null> {
  const placed = sessionId ? await projectIdOf(sessionId) : null

  if (!placed) return null
  const { teamId, userId, projectId } = placed
  const project = await mongoProjectStore.get(teamId, projectId)
  const repos = project && canSeeProject(project, userId) ? reposForBots(project.repos) : []

  return { projectId, repositories: new Set(repos.map((repo) => repo.fullName.toLowerCase())) }
}

/**
 * Refuses to nest a conversation where it would work for another project, or for none. One that
 * is in a project, or held to one, by its own field stays there wherever it is nested, and one in
 * no project may go anywhere.
 */
export async function assertStaysInProject(
  owner: { userId: string; teamId: string | undefined },
  sessionId: string,
  parentSessionId: string | null,
): Promise<void> {
  const conversation = await getConversationBySessionId(sessionId)

  if (!conversation || conversation.userId !== owner.userId) return
  if (conversation.mexericaProjectId || (await projectLimitOf(sessionId))) return
  const from = await projectIdOf(sessionId)

  if (!from || (owner.teamId && from.teamId !== owner.teamId)) return
  const to = parentSessionId ? await projectIdOf(parentSessionId) : null

  if (to?.projectId !== from.projectId)
    throw new AppError(
      403,
      'thread_leaves_project',
      'This thread works for the project of the conversation it is nested under. Nest it only under a conversation of the same project; its person can move it out in the app.',
    )
}

/** The same limit, for the conversation making this request; null for a person. */
export function githubScopeOfCaller(c: Context): Promise<GithubScope | null> {
  const agent = (c.var as { conversationAgent?: { sessionId?: string } }).conversationAgent
  const bearer = c.req.header('Authorization')?.slice('Bearer '.length)

  return githubScopeOf(
    agent?.sessionId ?? (bearer ? verifyPreviewMcpToken(bearer)?.sid : undefined),
  )
}

const outside = () =>
  new AppError(
    403,
    'github_repo_outside_project',
    'This conversation belongs to a project and reaches only the repositories the project lists for its Bots. Ask for the repository to be added to the project; do not try another account.',
  )

export function inGithubScope(scope: GithubScope | null, fullName: string): boolean {
  return !scope || scope.repositories.has(fullName.toLowerCase())
}

export function assertInGithubScope(scope: GithubScope | null, fullName: string): void {
  if (!inGithubScope(scope, fullName)) throw outside()
}

/** What to ask GitHub for: this installation's repositories that the project lists. */
export async function installationLimit(
  scope: GithubScope | null,
  installationId: number,
): Promise<InstallationTokenLimit | undefined> {
  if (!scope) return undefined
  const repositoryIds = scope.repositories.size
    ? (await listInstallationRepositories(installationId))
        .filter((repo) => inGithubScope(scope, repo.fullName))
        .map((repo) => repo.id)
    : []

  if (!repositoryIds.length) throw outside()

  return { projectId: scope.projectId, repositoryIds }
}

/** The installation's token, reaching no more than the conversation's project does. */
export async function tokenInScope(
  scope: GithubScope | null,
  installationId: number,
  permissions?: Record<string, string>,
): Promise<string> {
  const limit = await installationLimit(scope, installationId)

  return (await getInstallationToken(installationId, permissions, limit)).token
}
