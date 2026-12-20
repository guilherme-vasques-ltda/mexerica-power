// Whether creating or growing a machine stays within the team's account with the provider, so it
// runs without asking; false sends the person a card instead. Only an account whose use can be
// measured spares the card: the deployment's instabox account by the team's vCPU limit
// (box-instabox-limit.ts), another provider's by the account's own limits. A team's own instabox
// account, no account, a key the provider refused, a cost that cannot be projected, a limit that
// cannot be read: all are false, never a silent yes.
import { teamBoxUsage, teamVcpuLimit } from '@/lib/agent/devices/box-instabox-limit'

import { mongoCloudMachineStore } from '../box-drivers/machines'
import { BOX_DRIVERS } from '../box-drivers/registry'

import { listBoxAccounts, reserveBoxUsage } from './store'

import type { BoxAccount, BoxAccountUsage } from './store'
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
  /** Records a creation on the account; false when another reservation got there first. */
  reserve: (account: BoxAccount, next: BoxAccountUsage) => Promise<boolean>
  now: () => Date
}

/** How long a reserved creation counts as running before its machine has a record. */
const PENDING_MS = 15 * 60_000
const DAY_HOURS = 24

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
  reserve: reserveBoxUsage,
  now: () => new Date(),
})

/** The account the action runs on: the one named, else the provider's only one. */
export function accountFor(accounts: BoxAccount[], accountId?: string) {
  if (accountId) return accounts.find((account) => account._id === accountId)

  return accounts.length === 1 ? accounts[0] : undefined
}

const sizeAllowed = (account: BoxAccount, size?: string) =>
  account.limits.sizes.length === 0 || (size !== undefined && account.limits.sizes.includes(size))

/** With a dollar cap, what was spent today plus `hours` of `size` must stay within it. */
async function costFits(
  deps: AccountLimitDeps,
  account: BoxAccount,
  provider: string,
  size: string | undefined,
  hours: number,
) {
  const cap = account.limits.usdPerDay

  if (cap === undefined) return true
  const support = deps.drivers.boxDriver(provider)?.account
  const [spent, price] = await Promise.all([
    support?.spentTodayUsd?.(account._id),
    size === undefined ? undefined : support?.priceUsdPerHour?.(size),
  ])

  if (spent === undefined || price === undefined) return false

  return spent + price * Math.min(hours, DAY_HOURS) <= cap
}

async function newMachineFits(
  deps: AccountLimitDeps,
  account: BoxAccount,
  provider: string,
  size?: string,
) {
  if (!sizeAllowed(account, size)) return false
  const now = deps.now()
  const day = now.toISOString().slice(0, 10)
  const usage = account.usage
  const creates = usage?.day === day ? usage.creates : 0
  const pending = (usage?.pending ?? []).filter((at) => now.getTime() - at.getTime() < PENDING_MS)
  const running = (await deps.machines(account.teamId)).filter(
    (row) => row.provider === provider && row.accountId === account._id && !row.endingAt,
  ).length

  if (running + pending.length >= account.limits.maxRunning) return false
  if (creates >= account.limits.createsPerDay) return false
  if (!(await costFits(deps, account, provider, size, account.limits.autoStopHours))) return false

  return deps.reserve(account, {
    day,
    creates: creates + 1,
    pending: [...pending, now],
    rev: (usage?.rev ?? 0) + 1,
  })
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
      spend.accountId === undefined &&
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
      return (
        spend.size !== undefined &&
        sizeAllowed(account, spend.size) &&
        costFits(deps, account, provider, spend.size, account.limits.autoStopHours)
      )
    case 'extend':
      return (
        spend.hours !== undefined &&
        spend.hours <= account.limits.autoStopHours &&
        costFits(deps, account, provider, spend.size, spend.hours)
      )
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
