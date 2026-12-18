// The bot's connection pages also open from a plain browser: an instance admin signs in on the
// server's own web sign-in (/auth/social/login) and, within minutes, connects the bot. That
// session counts only on these pages, never on the rest of /admin.
import { getCookie } from 'hono/cookie'

import { config } from '@/config'
import { getTeamMembership } from '@/lib/identity'
import { authenticateSession } from '@/lib/identity/auth'
import { isMfaEnabled } from '@/lib/identity/mfa'
import { findLiveSession } from '@/lib/identity/sessions'

import type { Context } from 'hono'

export const WEB_SESSION_COOKIE = '__Host-nuphos-social'
/** How long after the web sign-in its session may start or finish the connection. */
export const WEB_ADMIN_FRESH_MS = 15 * 60_000

export type WebAdminDeps = {
  adminTeamId: () => string | undefined
  /** The session's start, read without extending it. */
  sessionStart: (token: string) => Promise<{ userId: string; createdAt: Date } | null>
  /** The person behind a sign-in session (never an agent run). */
  sessionUser: (token: string) => Promise<string | null>
  mfaOn: (userId: string) => Promise<boolean>
  isMember: (userId: string, teamId: string) => Promise<boolean>
  now: () => number
}

const liveDeps: WebAdminDeps = {
  adminTeamId: () => config.admin.teamId,
  sessionStart: async (token) => await findLiveSession(token, false),
  sessionUser: async (token) => {
    const identity = await authenticateSession(token)

    return identity && !identity.agentRun ? identity.user.id : null
  },
  mfaOn: isMfaEnabled,
  isMember: async (userId, teamId) => (await getTeamMembership(userId, teamId)) !== null,
  now: Date.now,
}

/** Whether a person is in this server's admin team now; unconfigured means nobody is. */
export async function isInstanceAdmin(
  userId: string,
  deps: Pick<WebAdminDeps, 'adminTeamId' | 'isMember'> = liveDeps,
): Promise<boolean> {
  const teamId = deps.adminTeamId()

  return Boolean(teamId) && (await deps.isMember(userId, teamId!))
}

/**
 * The admin behind the browser's web sign-in, or null. The sign-in must be recent, the person a
 * member of the admin team, and the account without two-step sign-in, which the web sign-in
 * cannot prove.
 */
export function webAdminCheck(deps: WebAdminDeps = liveDeps) {
  return async (c: Context): Promise<string | null> => {
    const token = getCookie(c, WEB_SESSION_COOKIE)
    const teamId = deps.adminTeamId()

    if (!token || !teamId) return null
    const session = await deps.sessionStart(token)
    const age = session ? deps.now() - session.createdAt.getTime() : Infinity

    if (!session || age < 0 || age > WEB_ADMIN_FRESH_MS) return null
    const userId = await deps.sessionUser(token)

    if (!userId || userId !== session.userId) return null
    if (await deps.mfaOn(userId)) return null

    return (await deps.isMember(userId, teamId)) ? userId : null
  }
}
