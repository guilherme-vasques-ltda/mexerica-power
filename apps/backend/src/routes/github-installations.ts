// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import type { TeamAuthVariables, GithubInstallationVariables } from '@/middleware/auth'

import { sessionTrailer } from '@/lib/agent/github-pull-autobind'
import { registerBindingAccessRoutes } from '@/lib/byos/access-routes'
import { findGithubInstallation } from '@/lib/byos/account'
import {
  GithubApiError,
  getGithubAppSlug,
  getInstallation,
  getInstallationToken,
  invalidateInstallationToken,
  listInstallationRepositories,
} from '@/lib/byos/github'
import { githubInstallStartUrl, signInstallFlowState } from '@/lib/byos/github-install-flow'
import { bindingShareSchema } from '@/lib/byos/initial-access'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'
import { getNuphosUserById } from '@/lib/identity'
import { parseObjectId } from '@/lib/objectid'
import { personalCredentialSubjectFor, personalGithubToken } from '@/lib/personal-credentials'
import { zv } from '@/lib/validate'
import {
  intersectGithubDownscopedPermissions,
  isDirectHumanSessionPrincipal,
} from '@/mexerica/direct-connector-write-helpers'
import {
  assertInGithubScope,
  githubScopeOfCaller,
  inGithubScope,
  installationLimit,
} from '@/mexerica/projects/github-scope'
import {
  disconnectBinding,
  requireCanDisconnect,
  requireGithubInstallation,
  requireGithubMemberAccess,
  requireTeamRole,
} from '@/middleware/auth'
import { teamByosBindings } from '@/models'
import { registerGithubRepoDataRoutes } from '@/routes/github-installations/repo-data'
import { handleGithubError, publicView } from '@/routes/github-installations/shared'

export { publicView } from '@/routes/github-installations/shared'

export const githubInstallationsRoutes = new Hono<{ Variables: TeamAuthVariables }>()

const bindSchema = z.object({
  installationId: z.number().int().positive(),
})

githubInstallationsRoutes.get('/', async (c) => {
  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const doc = await teamByosBindings().findOne(
    { _id: teamId },
    { projection: { githubInstallations: 1 } },
  )

  return c.json({
    installations: (doc?.githubInstallations ?? []).map(publicView),
  })
})

// The trailer a session puts on its commits so its PR is linked to it when opened.
githubInstallationsRoutes.get('/session-trailer', (c) => {
  const bearer = c.req.header('Authorization')?.slice('Bearer '.length)
  const sessionId = bearer ? verifyPreviewMcpToken(bearer)?.sid : undefined
  const repository = c.req.query('repository') ?? ''
  const branch = c.req.query('branch') ?? ''

  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !branch) {
    throw new AppError(400, 'invalid_request', 'repository (owner/name) and branch are required')
  }

  return c.json({ trailer: sessionId ? sessionTrailer(sessionId, repository, branch) : null })
})

githubInstallationsRoutes.get('/install-url', requireTeamRole('ADMINISTRATOR'), (c) => {
  if (
    (c.var as Record<string, unknown>).conversationAgent ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    !c.get('sessionId')
  ) {
    throw new AppError(403, 'forbidden', 'Interactive administrator session required')
  }
  const slug = getGithubAppSlug()
  const state = c.req.query('state')
  const share = c.req.query('shareMode')
    ? bindingShareSchema.safeParse({
        mode: c.req.query('shareMode'),
        memberIds: c.req.query('shareMemberIds')?.split(',').filter(Boolean),
      })
    : null

  if (share && !share.success) throw new AppError(400, 'invalid_share', 'shareMode is not valid')
  const url = githubInstallStartUrl(
    signInstallFlowState({
      t: c.get('teamId'),
      u: c.get('userId'),
      ...(state ? { s: state } : {}),
      ...(share?.data ? { sh: share.data } : {}),
    }),
  )

  if (!slug || !url) {
    throw new AppError(
      503,
      'github_app_not_configured',
      'GitHub App is not configured (set GITHUB_APP_SLUG and NUPHOS_PUBLIC_BACKEND_URL)',
    )
  }

  return c.json({ url, appSlug: slug })
})

// The GitHub setup callback binds after verifying the installer; this only
// confirms the result to clients that finish the flow by calling it.
githubInstallationsRoutes.post(
  '/',
  requireTeamRole('ADMINISTRATOR'),
  zv('json', bindSchema),
  async (c) => {
    const { installationId } = c.req.valid('json')
    const binding = await findGithubInstallation(
      parseObjectId(c.get('teamId'), 'teamId'),
      installationId,
    )

    if (!binding) {
      throw new AppError(
        403,
        'github_installation_not_verified',
        'GitHub did not confirm that you can access this installation. Install or configure the GitHub App from Nuphos again.',
      )
    }

    return c.json(publicView(binding), 201)
  },
)

const installationScoped = new Hono<{ Variables: GithubInstallationVariables }>()

installationScoped.use('*', requireGithubInstallation())

installationScoped.delete(
  '/',
  requireTeamRole('ADMINISTRATOR'),
  requireCanDisconnect('githubBinding'),
  async (c) => {
    const teamId = parseObjectId(c.get('teamId'), 'teamId')
    const installationId = c.get('githubInstallationId')

    await disconnectBinding(c, teamId, 'githubInstallations', { installationId })
    invalidateInstallationToken(installationId)

    return c.body(null, 204)
  },
)

registerBindingAccessRoutes(installationScoped, 'githubInstallations', (c) =>
  c.get('githubBinding'),
)

// Registered after the admin routes above, so it guards only the routes below,
// which all act with an installation token.
installationScoped.use('*', requireGithubMemberAccess())

installationScoped.get('/', async (c) => {
  const installationId = c.get('githubInstallationId')
  const accountLogin = c.get('githubAccountLogin')
  const accountType = c.get('githubAccountType')
  let live

  try {
    live = await getInstallation(installationId)
  } catch (e) {
    if (e instanceof GithubApiError && e.status === 404) {
      return c.json({
        installationId,
        accountLogin,
        accountType,
        suspended: true,
        permissions: {},
      })
    }
    handleGithubError(e, 'Failed to fetch installation')
  }

  return c.json({
    installationId,
    accountLogin,
    accountType,
    targetType: live.repositorySelection,
    suspended: live.suspendedAt !== null,
    permissions: live.permissions,
    events: live.events,
  })
})

installationScoped.get('/repositories', async (c) => {
  const installationId = c.get('githubInstallationId')

  try {
    const scope = await githubScopeOfCaller(c)
    const repos = await listInstallationRepositories(installationId)

    return c.json({ repositories: repos.filter((repo) => inGithubScope(scope, repo.fullName)) })
  } catch (e) {
    handleGithubError(e, 'Failed to list repositories')
  }
})

installationScoped.get('/token', requireTeamRole('ADMINISTRATOR', 'EDITOR'), async (c) => {
  const isDirectHuman = isDirectHumanSessionPrincipal(c.req.header('Authorization'), {
    sessionId: c.get('sessionId'),
    conversationAgent: (c.var as Record<string, unknown>).conversationAgent,
    cliToken: c.get('cliToken'),
    agentRun: c.get('agentRun'),
  })
  const installationId = c.get('githubInstallationId')

  try {
    const actor = await getNuphosUserById(c.get('userId'))

    if (!isDirectHuman) {
      // Conversation/runtime callers receive a strictly downscoped team App token
      // (contents:write for git + read-only scopes; never issues:write, pull_requests:write,
      // or an unrestricted personal bearer fallback) so git/read work while issue/PR writes
      // still flow through the provenance-enforcing proxy (MEP-900).
      const live = await getInstallation(installationId)
      const downscoped = intersectGithubDownscopedPermissions(live.permissions)

      if (Object.keys(downscoped).length === 0) {
        throw new AppError(
          403,
          'github_installation_insufficient_permissions',
          'GitHub installation grants no readable or contents permissions for conversation runtimes',
        )
      }
      const { token, expiresAt } = await getInstallationToken(
        installationId,
        downscoped,
        await installationLimit(await githubScopeOfCaller(c), installationId),
      )

      c.header('X-Credentials-Expires-At', expiresAt.toISOString())

      return c.json({
        token,
        expiresAt: expiresAt.toISOString(),
        commitCoAuthor: actor ? { name: actor.name, email: actor.email } : null,
        installationId,
        accountLogin: c.get('githubAccountLogin'),
        actor: { kind: 'team' as const },
        permissions: downscoped,
        downscoped: true,
      })
    }
    // Direct human session: preserve original personal/team token behavior.
    const subject = await personalCredentialSubjectFor(
      'github',
      c.req.header('Authorization'),
      c.req.query('identity'),
    )
    const personal = subject ? await personalGithubToken(subject.userId, installationId) : null
    const { token, expiresAt } = personal ?? (await getInstallationToken(installationId))

    if (expiresAt) c.header('X-Credentials-Expires-At', expiresAt.toISOString())

    return c.json({
      token,
      expiresAt: expiresAt?.toISOString() ?? null,
      commitCoAuthor: actor ? { name: actor.name, email: actor.email } : null,
      installationId,
      accountLogin: c.get('githubAccountLogin'),
      actor: personal ? { kind: 'personal', login: personal.login } : { kind: 'team' },
    })
  } catch (e) {
    if (e instanceof AppError) throw e
    handleGithubError(e, 'Failed to mint installation token')
  }
})

installationScoped.use('/repositories/:owner/:repo/*', async (c, next) => {
  assertInGithubScope(
    await githubScopeOfCaller(c),
    `${c.req.param('owner')}/${c.req.param('repo')}`,
  )
  await next()
})
registerGithubRepoDataRoutes(installationScoped)

githubInstallationsRoutes.route('/:installationId', installationScoped)
