// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { collectCookieTokenCandidates } from '@/lib/cookie-auth'
import { AppError } from '@/lib/errors'
import { authenticateSession, getTeamMembership } from '@/lib/identity'

import type { NuphosUser } from '@/lib/identity'
import type { MiddlewareHandler } from 'hono'

export type AdminVars = {
  adminAuthSource: 'nuphos-token'
  adminUserId?: string
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const FOREIGN_SITES = new Set(['cross-site', 'same-site'])

export const requireAdmin: MiddlewareHandler<{ Variables: AdminVars }> = async (c, next) => {
  // Admin auth is cookie-only, so refuse state changes another page triggered
  // (CSRF), a sibling subdomain included. Browsers always send Sec-Fetch-Site;
  // server-side callers that omit it are unaffected.
  if (!SAFE_METHODS.has(c.req.method) && FOREIGN_SITES.has(c.req.header('Sec-Fetch-Site') ?? '')) {
    throw new AppError(403, 'forbidden', 'Cross-site admin requests are not allowed')
  }
  const cookieAuth = await authenticateCookieAdmin(c.req.header('Cookie'))

  if (cookieAuth.status === 'ok') {
    c.set('adminAuthSource', 'nuphos-token')
    c.set('adminUserId', cookieAuth.user.id)
    await next()

    return
  }
  if (cookieAuth.status === 'not-admin') {
    throw new AppError(403, 'forbidden', `Nuphos user ${cookieAuth.user.id} is not an Nuphos admin`)
  }
  throw new AppError(401, 'unauthorized', 'Missing Nuphos token')
}

type CookieAdminAuthResult =
  | { status: 'ok'; user: NuphosUser }
  | { status: 'missing' }
  | { status: 'not-admin'; user: NuphosUser }

async function authenticateCookieAdmin(
  cookieHeader: string | undefined,
): Promise<CookieAdminAuthResult> {
  let authenticatedUser: NuphosUser | null = null

  for (const token of collectCookieTokenCandidates(cookieHeader, config.admin.cookieNames)) {
    const result = await authenticateSession(token)

    if (!result || result.agentRun) continue
    authenticatedUser = result.user
    if (await isAdminUser(result.user.id)) {
      return { status: 'ok', user: result.user }
    }
  }

  return authenticatedUser
    ? { status: 'not-admin', user: authenticatedUser }
    : { status: 'missing' }
}

// Admin = administrator of the admin team (config.admin.teamId). Unconfigured means
// nobody is an admin, which is the safe end of that choice. Read on every
// request, so removing someone from the team ends their access at once.
async function isAdminUser(userId: string): Promise<boolean> {
  const adminTeamId = config.admin.teamId

  if (!adminTeamId) return false

  return (await getTeamMembership(userId, adminTeamId))?.role === 'ADMINISTRATOR'
}
