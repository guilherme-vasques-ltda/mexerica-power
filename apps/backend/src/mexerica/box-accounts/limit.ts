// Whether creating or growing a machine stays within the team's account with the provider, so it
// runs without asking; false sends the person a card instead. Only an account whose use can be
// measured spares the card: the deployment's instabox account by the team's vCPU limit
// (box-instabox-limit.ts), another provider's by the account's own limits. A team's own instabox
// account, no account, a key the provider refused, a cost that cannot be projected, a limit that
// cannot be read: all are false, never a silent yes.
import { teamBoxUsage, teamVcpuLimit } from '@/lib/agent/devices/box-instabox-limit'
import { AppError } from '@/lib/errors'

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

/** How long a reserved creation counts as running while its machine has no record. */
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

const HOUR_MS = 3_600_000
const hoursBetween = (from: Date, to: Date) =>
  Math.max(0, (to.getTime() - from.getTime()) / HOUR_MS)

/** Today's start and end, UTC, as the provider's daily spending counts them. */
function dayOf(now: Date) {
  const start = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`)

  return {
    day: start.toISOString().slice(0, 10),
    start,
    end: new Date(start.getTime() + 24 * HOUR_MS),
  }
}

/** The account's usage today: a new day starts empty, a reservation older than PENDING_MS ends. */
export function usageToday(account: BoxAccount, now: Date): BoxAccountUsage & { usd: number } {
  const { day } = dayOf(now)
  const usage = account.usage
  const same = usage?.day === day

  return {
    day,
    creates: same ? usage.creates : 0,
    usd: same ? (usage.usd ?? 0) : 0,
    ...(same && usage.unmeasured ? { unmeasured: true } : {}),
    pending: (usage?.pending ?? []).filter((at) => now.getTime() - at.getTime() < PENDING_MS),
    rev: usage?.rev ?? 0,
  }
}

type Support = NonNullable<ReturnType<AccountLimitDeps['drivers']['boxDriver']>>['account']

/** `hours` of `size`; undefined when the size or its price is unknown. */
export async function projectedUsd(support: Support, size: string | undefined, hours: number) {
  if (size === undefined) return undefined
  const price = await support?.priceUsdPerHour?.(size).catch(() => undefined)

  return price === undefined ? undefined : price * hours
}

/** What an action adds to the account today: one more creation, and its projected cost. */
async function operation(
  deps: AccountLimitDeps,
  account: BoxAccount,
  provider: string,
  action: string,
  spend: BoxSpend,
) {
  const now = deps.now()
  const left = hoursBetween(now, dayOf(now).end)
  const support = deps.drivers.boxDriver(provider)?.account
  const hours =
    action === 'extend'
      ? Math.min(spend.hours ?? DAY_HOURS, left)
      : Math.min(account.limits.autoStopHours, left)
  const creates = action === 'create' || action === 'fork' ? 1 : 0

  return { now, support, creates, usd: await projectedUsd(support, spend.size, hours) }
}

/** Hours today of a machine from before today: midnight until it ends, stops or the day does. */
export function hoursToday(machine: CloudMachine, now: Date) {
  const { start, end } = dayOf(now)
  const stop = machine.endingAt ?? machine.expiresAt ?? end

  return machine.createdAt < start ? hoursBetween(start, stop < end ? stop : end) : 0
}

/**
 * What the account's machines from before today run up today, which the provider may not have
 * reported yet. Undefined when any active machine's price is unknown.
 */
async function carriedOverUsd(
  machines: CloudMachine[],
  support: Support,
  now: Date,
): Promise<number | undefined> {
  let total = 0

  for (const machine of machines) {
    const hours = hoursToday(machine, now)

    if (machine.endingAt && hours === 0) continue
    const usd = await projectedUsd(support, machine.size, hours)

    if (usd === undefined) return undefined
    total += usd
  }

  return total
}

/**
 * With a dollar cap: what the provider reports spent today, what the day's operations were
 * projected to cost, what earlier machines run up today and this action's cost stay within it.
 * Anything that cannot be read or projected is false.
 */
async function costFits(
  account: BoxAccount,
  machines: CloudMachine[],
  usage: ReturnType<typeof usageToday>,
  op: Awaited<ReturnType<typeof operation>>,
) {
  const cap = account.limits.usdPerDay

  if (cap === undefined) return true
  if (op.usd === undefined || usage.unmeasured) return false
  const [spent, carried] = await Promise.all([
    op.support?.spentTodayUsd?.(account._id),
    carriedOverUsd(machines, op.support, op.now),
  ])

  if (spent === undefined || carried === undefined) return false

  return spent + usage.usd + carried + op.usd <= cap
}

/** The day's usage with `op` added. */
function withOperation(
  usage: ReturnType<typeof usageToday>,
  op: Awaited<ReturnType<typeof operation>>,
): BoxAccountUsage {
  const unmeasured = usage.unmeasured === true || op.usd === undefined

  return {
    day: usage.day,
    creates: usage.creates + op.creates,
    usd: usage.usd + (op.usd ?? 0),
    ...(unmeasured ? { unmeasured } : {}),
    pending: op.creates ? [...usage.pending, op.now] : usage.pending,
    rev: usage.rev + 1,
  }
}

/** Writes on the account's usage as read, reading it again while another write gets there first. */
export async function writeOnAccount(
  deps: Pick<AccountLimitDeps, 'accounts'>,
  where: { teamId: string; provider: string; accountId?: string },
  write: (account: BoxAccount) => Promise<boolean>,
): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const account = accountFor(await deps.accounts(where.teamId, where.provider), where.accountId)

    if (!account || (await write(account))) return
  }
  throw new AppError(503, 'box_account_busy', 'The account is busy. Try again in a moment.')
}

/** Reservations whose machine has no record yet: each recorded machine covers one made before it. */
function unrecorded(pending: Date[], machines: CloudMachine[]) {
  const reserved = pending.map((at) => at.getTime()).sort((a, b) => a - b)
  let covered = 0

  for (const at of machines.map((row) => row.createdAt.getTime()).sort((a, b) => a - b))
    if (covered < reserved.length && (reserved[covered] ?? Infinity) <= at) covered++

  return reserved.length - covered
}

const SPENDING = ['create', 'fork', 'resize', 'extend']

async function fits(
  deps: AccountLimitDeps,
  account: BoxAccount,
  provider: string,
  action: string,
  spend: BoxSpend,
) {
  const { limits } = account

  if (action === 'resize' && (spend.size === undefined || !sizeAllowed(account, spend.size)))
    return false
  if (action === 'extend' && (spend.hours === undefined || spend.hours > limits.autoStopHours))
    return false
  const op = await operation(deps, account, provider, action, spend)
  const usage = usageToday(account, op.now)
  const machines = (await deps.machines(account.teamId)).filter(
    (row) => row.provider === provider && row.accountId === account._id,
  )

  if (op.creates) {
    const running = machines.filter((row) => !row.endingAt).length

    if (!sizeAllowed(account, spend.size)) return false
    if (running + unrecorded(usage.pending, machines) >= limits.maxRunning) return false
    if (usage.creates >= limits.createsPerDay) return false
  }
  if (!(await costFits(account, machines, usage, op))) return false

  return deps.reserve(account, withOperation(usage, op))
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

  if (!account || account.keyRejectedAt || !SPENDING.includes(action)) return false

  return fits(deps, account, provider, action, spend)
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

/**
 * After the person said yes on the card, the action still counts on the account: a creation in
 * the day's total, its cost in what the day committed, or the rest of the day asks when its cost
 * cannot be projected. instabox counts its machines where they start.
 */
export function accountUse(deps: AccountLimitDeps = defaultAccountLimitDeps()) {
  return async (
    ctx: { teamId: string },
    provider: string,
    action: string,
    spend: BoxSpend = {},
  ): Promise<void> => {
    if (provider === 'instabox' || !SPENDING.includes(action)) return
    const where = { teamId: ctx.teamId, provider, accountId: spend.accountId }

    await writeOnAccount(deps, where, async (account) => {
      const op = await operation(deps, account, provider, action, spend)

      return deps.reserve(account, withOperation(usageToday(account, op.now), op))
    })
  }
}
