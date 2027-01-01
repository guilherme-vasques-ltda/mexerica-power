// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { isMfaEnabled } from '@/lib/identity/mfa'
import { userSessions } from '@/lib/identity/sessions'

/**
 * Step-up re-authentication. A session counts as recently verified for
 * a window after it was signed in to, or after its last `markVerified` (a
 * code entered on POST /auth/mfa/reauth). With MFA on, sign-in itself needed
 * the second factor, so either moment is a second-factor check.
 *
 * MFA is optional, so accounts without it are only asked for a recent sign-in
 * where `forEveryAccount` says so (turning MFA on); elsewhere they pass.
 */
const WINDOW_MS = 30 * 60 * 1000

/** For what cannot be undone, and for a new way into the account. */
export const SHORT_WINDOW_MS = 10 * 60 * 1000
const FINAL: [string, RegExp][] = [
  ['DELETE', /^\/teams\/[^/]+\/?$/],
  ['POST', /^\/teams\/[^/]+\/transfer-ownership\/?$/],
  ['POST', /^\/auth\/account-deletion\/?$/],
]

export const stepUpWindow = (method: string, path: string): number =>
  FINAL.some(([m, p]) => m === method && p.test(path)) ? SHORT_WINDOW_MS : WINDOW_MS

/** Where a tool or cloud credential is bound to a team. */
const CONNECTORS = [
  'aliyun-accounts',
  'asana-accounts',
  'aws-accounts',
  'azure-accounts',
  'betterstack-integrations',
  'box-accounts',
  'cloudflare-accounts',
  'database-connections',
  'gcp-projects',
  'github-installations',
  'gitlab-bindings',
  'google-oauth-client',
  'grafana-instances',
  'hetzner-accounts',
  'huawei-accounts',
  'instabox-accounts',
  'jira-sites',
  'linear-workspaces',
  'linode-accounts',
  'notion-integrations',
  'onprem-clusters',
  'plaud-accounts',
  'posthog-integrations',
  'resend-integrations',
  'secureframe-integrations',
  'sentry-accounts',
  'sonarqube-integrations',
  'tailscale-clients',
  'tencent-accounts',
  'trello-integrations',
  'upstash-accounts',
  'figma-integrations',
  'supabase-integrations',
  'vercel-integrations',
  'canva-integrations',
  'uptime-kuma-instances',
  'vanta-integrations',
  'volcengine-accounts',
  'zeabur-providers',
].join('|')

/** The sensitive actions: what a stolen session should not be able to do alone. */
const STEP_UP: [RegExp, RegExp][] = [
  // Connecting or changing a credential, including starting its OAuth flow.
  // `test` only tries a connection and binds nothing.
  [/^(POST|PUT|PATCH)$/, new RegExp(`^/teams/[^/]+/(${CONNECTORS})(/(?!test/?$)[^/]+)?/?$`)],
  [/^DELETE$/, /^\/teams\/[^/]+\/box-accounts\/[^/]+\/?$/],
  [/^POST$/, /^\/teams\/[^/]+\/connector-oauth\/[^/]+\/complete\/?$/],
  [/^POST$/, /^\/personal-credentials\/[^/]+\/(start|complete)\/?$/],
  [/^PUT$/, /^\/personal-credentials\/gmail-accounts\/[^/]+\/bots\/[^/]+\/?$/],
  // Minting a credential for a terminal, a device or an agent.
  [/^POST$/, /^\/auth\/cli-tokens\/?$/],
  [/^POST$/, /^\/auth\/device\/approve\/?$/],
  [/^POST$/, /^\/agent\/devices\/join-tokens\/?$/],
  // Letting someone else in.
  [/^POST$/, /^\/teams\/[^/]+\/invitations\/?$/],
  [/^PUT$/, /^\/teams\/[^/]+\/allowed-email-domains\/?$/],
  // The team and the account themselves.
  [/^DELETE$/, /^\/teams\/[^/]+\/?$/],
  [/^PATCH$/, /^\/teams\/[^/]+\/members\/[^/]+\/?$/],
  [/^POST$/, /^\/teams\/[^/]+\/transfer-ownership\/?$/],
  [/^POST$/, /^\/auth\/account-deletion\/?$/],
]

export function isMcpRegistrationStepUpRoute(method: string, path: string): boolean {
  return (
    (method === 'POST' && /^\/teams\/[^/]+\/mcp-servers\/?$/.test(path)) ||
    (method === 'PATCH' && /^\/teams\/[^/]+\/mcp-servers\/[^/]+\/?$/.test(path))
  )
}

export function isStepUpRoute(method: string, path: string): boolean {
  return (
    isMcpRegistrationStepUpRoute(method, path) ||
    STEP_UP.some(([m, p]) => m.test(method) && p.test(path))
  )
}

export async function requireRecentVerification(
  userId: string,
  sessionId: string | undefined,
  forEveryAccount = false,
  windowMs = forEveryAccount ? SHORT_WINDOW_MS : WINDOW_MS,
): Promise<void> {
  const mfa = await isMfaEnabled(userId)

  if (!mfa && !forEveryAccount) return
  // Only a sign-in session has a verification time to check.
  if (!sessionId) throw new AppError(403, 'session_required', 'Sign in again to continue')
  const session = await userSessions().findOne(
    { _id: new ObjectId(sessionId) },
    { projection: { createdAt: 1, verifiedAt: 1 } },
  )
  const verifiedAt = session?.verifiedAt ?? session?.createdAt

  if (verifiedAt && Date.now() - verifiedAt.getTime() < windowMs) return
  // `method` tells the app what to ask for: a code, or signing in again.
  throw new AppError(
    403,
    'reauth_required',
    mfa ? 'Enter a code from your authenticator app to continue.' : 'Sign in again to continue.',
    { method: mfa ? 'mfa' : 'sign_in' },
  )
}

/** The same rule for a page that asks for the code itself instead of answering an error. */
export async function isRecentlyVerified(
  userId: string,
  sessionId: string | undefined,
): Promise<boolean> {
  try {
    await requireRecentVerification(userId, sessionId)

    return true
  } catch (error) {
    if (error instanceof AppError && error.code === 'reauth_required') return false
    throw error
  }
}

export async function markVerified(sessionId: string): Promise<void> {
  await userSessions().updateOne(
    { _id: new ObjectId(sessionId) },
    { $set: { verifiedAt: new Date() } },
  )
}
