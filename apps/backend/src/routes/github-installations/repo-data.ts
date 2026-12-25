import { z } from 'zod'

import { getInstallationToken } from '@/lib/byos/github'
import { zv } from '@/lib/validate'
import { githubJsonFor, handleGithubRepoError } from '@/routes/github-installations/shared'

import { registerGithubPullDetailRoute } from './pull-detail'

import type { GithubInstallationVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

const pullsQuerySchema = z.object({
  state: z.enum(['open', 'closed', 'all']).default('open'),
  per_page: z.coerce.number().int().min(1).max(100).default(30),
  page: z.coerce.number().int().min(1).default(1),
})

const repoParamSchema = z.object({
  owner: z.string().min(1),
  repo: z.string().min(1),
})

const runsQuerySchema = z.object({
  per_page: z.coerce.number().int().min(1).max(100).default(30),
  page: z.coerce.number().int().min(1).default(1),
})

export function registerGithubRepoDataRoutes(
  installationScoped: Hono<{ Variables: GithubInstallationVariables }>,
) {
  registerGithubPullDetailRoute(installationScoped)

  installationScoped.get(
    '/repositories/:owner/:repo/pulls',
    zv('param', repoParamSchema),
    zv('query', pullsQuerySchema),
    async (c) => {
      const installationId = c.get('githubInstallationId')
      const { owner, repo } = c.req.valid('param')
      const { state, per_page, page } = c.req.valid('query')

      try {
        const { token } = await getInstallationToken(installationId)
        const raw = await githubJsonFor(
          token,
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        )<
          {
            number: number
            title: string
            state: string
            draft: boolean
            user: { login: string; avatar_url: string } | null
            labels: { name: string; color: string }[]
            created_at: string
            updated_at: string
            html_url: string
            head: { ref: string }
            base: { ref: string }
          }[]
        >(`/pulls?state=${state}&per_page=${String(per_page)}&page=${String(page)}`, 'pulls')
        const pulls = raw.map((pr) => ({
          number: pr.number,
          title: pr.title,
          state: pr.state,
          draft: pr.draft,
          author: pr.user?.login ?? null,
          authorAvatarUrl: pr.user?.avatar_url ?? null,
          labels: pr.labels.map((l) => ({ name: l.name, color: l.color })),
          createdAt: pr.created_at,
          updatedAt: pr.updated_at,
          htmlUrl: pr.html_url,
          headRef: pr.head.ref,
          baseRef: pr.base.ref,
        }))

        return c.json({ pulls })
      } catch (e) {
        handleGithubRepoError(e, 'pull request', 'Failed to list pull requests')
      }
    },
  )

  installationScoped.get(
    '/repositories/:owner/:repo/actions/runs',
    zv('param', repoParamSchema),
    zv('query', runsQuerySchema),
    async (c) => {
      const installationId = c.get('githubInstallationId')
      const { owner, repo } = c.req.valid('param')
      const { per_page, page } = c.req.valid('query')

      try {
        const { token } = await getInstallationToken(installationId)
        const raw = await githubJsonFor(
          token,
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        )<{
          total_count: number
          workflow_runs: {
            id: number
            name: string | null
            status: string | null
            conclusion: string | null
            event: string
            head_branch: string | null
            head_sha: string
            created_at: string
            updated_at: string
            html_url: string
          }[]
        }>(`/actions/runs?per_page=${String(per_page)}&page=${String(page)}`, 'actions/runs')
        const runs = raw.workflow_runs.map((r) => ({
          id: r.id,
          name: r.name,
          status: r.status,
          conclusion: r.conclusion,
          event: r.event,
          headBranch: r.head_branch,
          headSha: r.head_sha,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
          htmlUrl: r.html_url,
        }))

        return c.json({ runs, totalCount: raw.total_count })
      } catch (e) {
        handleGithubRepoError(e, 'Actions', 'Failed to list workflow runs')
      }
    },
  )
}
