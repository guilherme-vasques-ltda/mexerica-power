// The person's own Slack account: a user token with user scopes and no bot. It reads, and writes
// only for who allowed replies.
import { config } from '@/config'
import { logEvent } from '@/lib/observability'

import { revokeUnlessHeld } from '../accounts'
import { inboxAccounts } from '../store'
import { withAccess } from '../tokens'
import { InboxError } from '../types'

import { asAccount, slackRequest } from './client'
import { forgetContexts, threadContext } from './context'
import { forgetExcerpts } from './excerpts'
import { forgetLookups, personOf } from './lookups'
import { followFromLink } from './follow-link'
import { listThreads, threadOf } from './read'
import { acknowledgeGap, markBroken, slackRecovery } from './recovery-store'
import { SLACK_WRITE_SCOPE, slackReplies } from './reply'
import { unwant } from './sweep-store'
import { followThread, slackReady, slackThreads } from './store'

import type { InboxDeps, InboxGrant, InboxProvider } from '../types'

export const SLACK_INBOX_SCOPES = ['channels:history', 'channels:read', 'users:read']

const app = () => config.mexericaPersonalInbox.slack

const credentials = () => ({
  client_id: app().clientId ?? '',
  client_secret: app().clientSecret ?? '',
})

type TokenFields = {
  id?: string
  access_token?: string
  refresh_token?: string
  expires_in?: number
  scope?: string
  token_type?: string
}

function grantFrom(token: TokenFields, scopes: string[], deps: InboxDeps): InboxGrant {
  if (!token.access_token || (token.token_type && token.token_type !== 'user')) {
    throw new InboxError('auth')
  }

  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? null,
    expiresAt: token.expires_in ? (deps.now?.() ?? Date.now()) + token.expires_in * 1000 : null,
    scopes: token.scope ? token.scope.split(',') : scopes,
  }
}

/** A sign-in that fails after Slack gave its token must not leave it standing there. */
async function revokeRefused(user: TokenFields, workspaceId: string | undefined, deps: InboxDeps) {
  const { id: externalUserId, access_token: accessToken } = user

  if (!accessToken) return
  // Not knowing whose it is, revoking could end the account where it is in use.
  if (!externalUserId || !workspaceId) {
    logEvent('warn', 'mexerica.personal_inbox.grant_not_revoked', {
      source: 'slack',
      reason: 'identity_unknown',
    })

    return
  }
  const grant = { accessToken, refreshToken: null, expiresAt: null, scopes: [] }
  const account = { source: 'slack' as const, externalUserId, workspaceId }

  await revokeUnlessHeld(account, () => grant, deps).catch(() => false)
}

/**
 * Signing in again replaces the token held, and one that ended without its event would take with it
 * what was missed. So each is asked about first; one not proven to work counts as a loss.
 */
async function checkHeld(externalUserId: string, workspaceId: string, deps: InboxDeps) {
  const held = await inboxAccounts()
    .find({ source: 'slack', workspaceId, externalUserId, status: 'active' })
    .toArray()

  // At the same time: the sign-in waits for the slowest, not for one after another.
  await Promise.all(
    held.map(({ _id }) =>
      withAccess(_id, deps, (access) => asAccount(access, 'auth.test', {}, deps)).catch(() =>
        markBroken([_id.toHexString()]),
      ),
    ),
  )
}

export const slackInboxProvider: InboxProvider = {
  source: 'slack',
  available: () => !!(app().clientId && app().clientSecret && app().signingSecret),
  canReply: () => true,
  replies: slackReplies,
  authorizeUrl: ({ redirectUri, state, write }) =>
    `https://slack.com/oauth/v2/authorize?${new URLSearchParams({
      client_id: app().clientId ?? '',
      user_scope: [...SLACK_INBOX_SCOPES, ...(write ? [SLACK_WRITE_SCOPE] : [])].join(','),
      redirect_uri: redirectUri,
      state,
    }).toString()}`,

  async exchange({ code, redirectUri }, deps) {
    const reply = await slackRequest(
      'oauth.v2.access',
      { ...credentials(), code, redirect_uri: redirectUri },
      deps,
    )
    const user = (reply.authed_user ?? {}) as TokenFields
    const team = (reply.team ?? {}) as { id?: string; name?: string }

    try {
      const grant = grantFrom(user, SLACK_INBOX_SCOPES, deps)

      if (
        !user.id ||
        !team.id ||
        !SLACK_INBOX_SCOPES.every((each) => grant.scopes.includes(each))
      ) {
        throw new InboxError('auth')
      }
      const access = {
        accountId: `sign-in:${team.id}:${user.id}`,
        externalUserId: user.id,
        workspaceId: team.id,
        scopes: grant.scopes,
        accessToken: grant.accessToken,
        generation: 0,
      }
      const found = await personOf(access, user.id, deps)
      const workspace = team.name ?? team.id

      await checkHeld(user.id, team.id, deps)

      return {
        grant,
        identity: {
          externalUserId: user.id,
          workspaceId: team.id,
          name: `${found?.display || user.id} · ${workspace}`,
          person: found?.name ?? '',
          workspace,
        },
      }
    } catch (error) {
      await revokeRefused(user, team.id, deps)
      throw error
    }
  },

  async refresh(grant, deps) {
    const reply = await slackRequest(
      'oauth.v2.access',
      { ...credentials(), grant_type: 'refresh_token', refresh_token: grant.refreshToken ?? '' },
      deps,
    )
    const token = (reply.access_token ? reply : (reply.authed_user ?? {})) as TokenFields

    return grantFrom(token, grant.scopes, deps)
  },

  async revoke(grant, deps) {
    try {
      const reply = await slackRequest('auth.revoke', {}, deps, grant.accessToken)

      return reply.revoked === true
    } catch (error) {
      return error instanceof InboxError && error.kind === 'auth'
    }
  },

  list: listThreads,
  context: threadContext,
  followLink: followFromLink,

  async follow(accountId, ref, following, deps) {
    await slackReady()
    const { channelId, threadTs } = threadOf(ref)
    const now = deps.now?.() ?? Date.now()

    if (!(await followThread(accountId, channelId, threadTs, following, now))) {
      throw new InboxError('access')
    }
  },

  acknowledgeGap,

  async forget(accountId) {
    await slackThreads().deleteMany({ accountId })
    await slackRecovery().deleteMany({ accountId })
    await unwant([accountId])
    forgetExcerpts(accountId)
    forgetLookups(accountId)
    forgetContexts(accountId)
  },
}
