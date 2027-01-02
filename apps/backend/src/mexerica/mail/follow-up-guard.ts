import { config } from '@/config'
import { getTeamMembership } from '@/lib/identity'

import { mayInterrupt } from '../berga/brief-policy'
import { readPreferences } from '../berga/brief-store'
import { silencedUntilOf } from '../silence/store'

import { mailAccounts, owned } from './accounts'

import type { GmailRow } from './accounts'
import type { FollowUp } from './follow-up-policy'
import type { GmailConnection } from './gmail-connection'
import type { MailRun, MailScope } from './plugin'

export type WatchContext = {
  scope: MailScope
  run: MailRun
  connection: Pick<GmailConnection, 'ask' | 'switchedOff'>
  now: () => Date
}
export const followUpsEnabled = () => config.mexericaMail.followUps
export const followUpStockEnabled = () => followUpsEnabled() && config.mexericaMail.followUpStock

export function watchAccount(scope: MailScope, row: GmailRow) {
  return {
    ...owned(scope),
    _id: row._id,
    provider: 'gmail' as const,
    revision: row.revision,
    status: 'connected' as const,
    'direct.secret': { $exists: true },
    'direct.access': 'read',
  }
}

export async function allowed(ctx: WatchContext, row: GmailRow, revision: number) {
  await ctx.run.guard()
  if (!followUpsEnabled() || (await ctx.connection.switchedOff(ctx.scope))) return false
  const { preferences, revisions } = await readPreferences(ctx.scope)

  if (!preferences.email || revision !== revisions.email) return false
  if (!(await getTeamMembership(ctx.scope.userId, ctx.scope.teamId))) return false

  return Boolean(
    await mailAccounts().findOne(watchAccount(ctx.scope, row), { projection: { _id: 1 } }),
  )
}

export function currentWatch(
  ctx: WatchContext,
  row: GmailRow,
  item: FollowUp,
  checkVersion?: string,
) {
  return mailAccounts().findOne(
    {
      ...watchAccount(ctx.scope, row),
      followUps: {
        $elemMatch: {
          version: item.version,
          ...(checkVersion ? { checkVersion, lease: { $exists: false } } : {}),
        },
      },
    },
    { projection: { _id: 1 } },
  )
}

export async function canCheck(ctx: WatchContext) {
  const { preferences } = await readPreferences(ctx.scope)
  const now = ctx.now()

  return mayInterrupt(preferences, now, await silencedUntilOf(ctx.scope.userId, now))
}
