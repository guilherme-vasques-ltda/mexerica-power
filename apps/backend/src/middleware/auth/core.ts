// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { canMintCredentials } from '@/lib/byos/credential-role'
import { AppError } from '@/lib/errors'
import { authenticateToken, getTeamMembership, signInTime } from '@/lib/identity'
import { consentVersionHeader, readAIConsent, shownConsentVersion } from '@/lib/identity/ai-consent'
import { cliTokenDenied } from '@/lib/identity/cli-token-access'
import { authenticateCliToken, isCliToken } from '@/lib/identity/cli-tokens'
import {
  isMcpRegistrationStepUpRoute,
  isStepUpRoute,
  requireRecentVerification,
  stepUpWindow,
} from '@/lib/identity/step-up'
import { runInTokenTeamScope } from '@/lib/identity/token-team-scope'
import { adoptRequestLanguage } from '@/mexerica/language-adopt'
import {
  buildLegalConsentStatus,
  legalConsentSupported,
  readLegalConsent,
} from '@/mexerica/legal-consent/store'
import { withRequestReads } from '@/mexerica/request-reads/reads'
import { asAgent } from '@/mexerica/reserved-bots/scope'
import { bindingAccessPrincipals, SHARED_CONNECTION_REASON } from '@/middleware/auth/binding-access'

import type { NuphosTeamRole } from '@/lib/identity'
import type { StoredLegalConsent } from '@/mexerica/legal-consent/store'
import type { AuthVariables, TeamAuthVariables } from '@/middleware/auth/types'
import type { Context, MiddlewareHandler } from 'hono'

async function enforceLegalConsent(
  c: Context,
  userId: string,
  saved: StoredLegalConsent | undefined,
): Promise<void> {
  if (
    !legalConsentSupported((name) => c.req.header(name)) ||
    c.req.path.startsWith('/auth/') ||
    c.req.path.startsWith('/push/devices') ||
    /\/(abort|cancel|cancel-runtime)$/.test(c.req.path)
  ) {
    return
  }
  const status = saved ? buildLegalConsentStatus(saved) : await readLegalConsent(userId)

  if (!status.allAccepted) {
    throw new AppError(
      403,
      'legal_consent_required',
      'Review and accept the current Terms of Service and Privacy Policy before continuing',
    )
  }
}

export const requireAuth: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
  const header = c.req.header('Authorization')

  if (!header?.startsWith('Bearer ')) {
    throw new AppError(401, 'unauthorized', 'Missing Bearer token')
  }
  const token = header.slice('Bearer '.length)
  const signedInAt = signInTime()

  const result = isCliToken(token)
    ? await authenticateCliToken(token)
    : await authenticateToken(token)

  if (!result) {
    throw new AppError(401, 'unauthorized', 'Invalid or expired token')
  }

  const { user } = result
  const cliToken = 'cliToken' in result ? result.cliToken : undefined
  const limited =
    cliToken ?? ('agentRun' in result && result.agentRun ? { kind: 'run' as const } : null)
  const denied = limited && cliTokenDenied(limited, c.req.method, c.req.path)

  if (denied) throw new AppError(403, 'cli_token_forbidden', denied)
  const mcpRegistration = isMcpRegistrationStepUpRoute(c.req.method, c.req.path)
  const sessionId = 'sessionId' in result ? result.sessionId : undefined

  // Other existing step-up routes exempt limited credentials after minting.
  if (mcpRegistration && (limited || !sessionId)) {
    throw new AppError(403, 'session_required', 'Sign in again to continue')
  }
  if (!limited && isStepUpRoute(c.req.method, c.req.path)) {
    await requireRecentVerification(
      user.id,
      sessionId,
      false,
      stepUpWindow(c.req.method, c.req.path),
    )
  }

  if (!ObjectId.isValid(user.id)) {
    throw new AppError(500, 'invalid_user_id', 'Backend returned a non-ObjectId user id')
  }

  const consentVersion = consentVersionHeader((n) => c.req.header(n))

  if (
    consentVersion &&
    !c.req.path.startsWith('/auth/') &&
    !c.req.path.startsWith('/push/devices') &&
    !/\/(abort|cancel|cancel-runtime)$/.test(c.req.path)
  ) {
    const shown = shownConsentVersion(consentVersion)

    if (!shown || !(await readAIConsent(user.id, shown)).accepted) {
      throw new AppError(
        403,
        'ai_consent_required',
        'Review and accept the current AI data sharing notice in the app before using AI features',
      )
    }
  }

  await enforceLegalConsent(c, user.id, 'legalConsent' in result ? result.legalConsent : undefined)

  const adopted = await adoptRequestLanguage(
    user,
    {
      atlasLocale: c.req.header('X-Atlas-Locale'),
      acceptLanguage: c.req.header('Accept-Language'),
    },
    !limited,
  )

  c.set('userId', user.id)
  c.set('signedInAt', signedInAt)
  c.set('userEmail', user.email)
  c.set('userName', user.name)
  c.set('user', adopted ? { ...user, language: adopted } : user)
  c.set('authToken', token)
  if ('sessionId' in result && result.sessionId) c.set('sessionId', result.sessionId)
  if (cliToken) c.set('cliToken', cliToken)
  if ('agentRun' in result && result.agentRun) c.set('agentRun', true)
  const scoped = () => {
    if (!limited || limited.kind === 'personal') return next()
    const runSessionId = 'runSessionId' in result ? result.runSessionId : undefined

    // Mexerica (MEP-1574): an agent works on its own side of the line around a reserved Bot.
    return asAgent(
      c,
      {
        observer: cliToken ? (cliToken.botSessionId ?? '') : (runSessionId ?? ''),
        userId: user.id,
        ...(cliToken?.teamId ? { teamId: cliToken.teamId } : {}),
      },
      next,
    )
  }

  // A read asks who is in the team, and which computers it has, several times along its way.
  const run = c.req.method === 'GET' ? () => withRequestReads(scoped) : scoped

  if (cliToken?.teamId) return runInTokenTeamScope(cliToken.teamId, run)
  await run()
}

export function requireTeamMember(): MiddlewareHandler<{ Variables: TeamAuthVariables }> {
  return async (c, next) => {
    const userId = c.get('userId')
    const teamIdParam = c.req.param('teamId')

    if (!teamIdParam) throw new AppError(400, 'invalid_request', 'Missing teamId param')
    if (!ObjectId.isValid(teamIdParam)) {
      throw new AppError(400, 'invalid_id', `Invalid teamId: ${teamIdParam}`)
    }

    const membership = await getTeamMembership(userId, teamIdParam)

    if (!membership) {
      throw new AppError(403, 'forbidden', 'You are not a member of this team')
    }

    // Team data is stored and matched under the lowercase id.
    c.set('teamId', teamIdParam.toLowerCase())
    c.set('teamRole', membership.role)
    c.set('team', membership.team)
    const others = bindingAccessPrincipals(c).filter((id) => id !== userId)

    if (others.length > 0)
      c.set('conversationMayUseShared', await canMintCredentials(teamIdParam, others))
    await next()
    if (c.get('sharedConnectionRefused') && c.error instanceof AppError && c.error.status === 403)
      c.res = c.json({ error: { code: c.error.code, message: SHARED_CONNECTION_REASON } }, 403)
  }
}

/** The roles a team-role gate admits, readable off the middleware so the route
 *  table test can check every route's gate without calling it. */
export type TeamRoleGate = MiddlewareHandler<{ Variables: TeamAuthVariables }> & {
  teamRoles: readonly NuphosTeamRole[]
}

export function requireTeamRole(...allowed: NuphosTeamRole[]): TeamRoleGate {
  const gate: MiddlewareHandler<{ Variables: TeamAuthVariables }> = async (c, next) => {
    const role = c.get('teamRole')

    if (!allowed.includes(role)) {
      throw new AppError(403, 'forbidden', `Requires one of: ${allowed.join(', ')}`)
    }
    await next()
  }

  return Object.assign(gate, { teamRoles: allowed })
}

/** Reads, plus the datasource query endpoint, which is a POST but changes nothing. */
export function isGrafanaRead(method: string, upstreamPath: string): boolean {
  return (
    method === 'GET' || method === 'HEAD' || (method === 'POST' && upstreamPath === 'api/ds/query')
  )
}

/** The Grafana proxy runs as the admin-bound service account, so viewers may only read. */
export function requireGrafanaWriteRole(): MiddlewareHandler<{ Variables: TeamAuthVariables }> {
  return async (c, next) => {
    const upstreamPath = c.req.path.slice(c.req.path.indexOf('/proxy/') + '/proxy/'.length)

    if (!isGrafanaRead(c.req.method, upstreamPath) && c.get('teamRole') === 'VIEWER') {
      throw new AppError(403, 'forbidden', 'Requires one of: ADMINISTRATOR, EDITOR')
    }
    await next()
  }
}
