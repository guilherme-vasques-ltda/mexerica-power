// Whether creating or growing a machine stays within the team's account with the provider, so it
// runs without asking; false sends the person a card instead. On instabox the limit is the team's
// vCPU limit (box-instabox-limit.ts); elsewhere it is the account's own limits. No account, a key
// the provider refused, a limit that cannot be read: all are false, never a silent yes.
import { teamBoxUsage, teamVcpuLimit } from '@/lib/agent/devices/box-instabox-limit'

import { mongoCloudMachineStore } from '../box-drivers/machines'
import { BOX_DRIVERS } from '../box-drivers/registry'

import { listBoxAccounts } from './store'

import type { BoxAccount } from './store'
import type { CloudMachine } from '../box-drivers/machines'
import type { BoxDriverRegistry } from '../box-drivers/registry'

/** What an action would order or grow, as far as the caller knows it. */
export type BoxSpend = { accountId?: string; size?: string; vcpus?: number; hours?: number }

export type AccountLimitDeps = {
  accounts: (teamId: string, provider: string) => Promise<BoxAccount[]>
  machines: (teamId: string) => Promise<CloudMachine[]>
  drivers: Pick<BoxDriverRegistry, 'boxDriver'>
  /** Whether `vcpus` more fit the team's instabox limit now; false when the team has none. */
  instaboxFits: (teamId: string, vcpus: number) => Promise<boolean>
  now: () => Date
}

const DAY_MS = 24 * 3_600_000

async function instaboxFits(teamId: string, vcpus: number) {
  const { limit } = await teamVcpuLimit(teamId)

  if (limit === undefined) return false

  return (await teamBoxUsage(teamId)).usedVcpus + vcpus <= limit
}

export const defaultAccountLimitDeps = (): AccountLimitDeps => ({
  accounts: listBoxAccounts,
  machines: (teamId) => mongoCloudMachineStore().listTeam(teamId),
  drivers: BOX_DRIVERS,
  instaboxFits,
  now: () => new Date(),
})

/** The account the action runs on: the one named, else the provider's only one. */
export function accountFor(accounts: BoxAccount[], accountId?: string) {
  if (accountId) return accounts.find((account) => account._id === accountId)

  return accounts.length === 1 ? accounts[0] : undefined
}

const sizeAllowed = (account: BoxAccount, size?: string) =>
  account.limits.sizes.length === 0 || (size !== undefined && account.limits.sizes.includes(size))

async function newMachineFits(
  deps: AccountLimitDeps,
  account: BoxAccount,
  provider: string,
  size?: string,
) {
  const mine = (await deps.machines(account.teamId)).filter(
    (row) => row.provider === provider && row.accountId === account._id,
  )
  const since = deps.now().getTime() - DAY_MS
  const running = mine.filter((row) => !row.endingAt).length
  const createdToday = mine.filter((row) => row.createdAt.getTime() > since).length

  if (running >= account.limits.maxRunning || createdToday >= account.limits.createsPerDay)
    return false
  if (!sizeAllowed(account, size)) return false
  if (account.limits.usdPerDay === undefined) return true
  const spent = await deps.drivers.boxDriver(provider)?.account?.spentTodayUsd?.(account._id)

  return spent !== undefined && spent < account.limits.usdPerDay
}

async function decide(
  deps: AccountLimitDeps,
  teamId: string,
  provider: string,
  action: string,
  spend: BoxSpend,
) {
  if (provider === 'instabox')
    return (
      (action === 'create' || action === 'resize') &&
      spend.vcpus !== undefined &&
      deps.instaboxFits(teamId, spend.vcpus)
    )
  const account = accountFor(await deps.accounts(teamId, provider), spend.accountId)

  if (!account || account.keyRejectedAt) return false
  switch (action) {
    case 'create':
    case 'fork':
      return newMachineFits(deps, account, provider, spend.size)
    case 'resize':
      return spend.size !== undefined && sizeAllowed(account, spend.size)
    case 'extend':
      return spend.hours !== undefined && spend.hours <= account.limits.autoStopHours
    default:
      return false
  }
}

/** BoxToolDeps.withinAccountLimit: whatever cannot be read asks the person instead. */
export function accountLimit(deps: AccountLimitDeps = defaultAccountLimitDeps()) {
  return async (
    ctx: { teamId: string },
    provider: string,
    action: string,
    spend: BoxSpend = {},
  ): Promise<boolean> => decide(deps, ctx.teamId, provider, action, spend).catch(() => false)
}
