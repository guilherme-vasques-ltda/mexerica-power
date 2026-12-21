// When a machine from before today ends, what it ran up today stays on its account's usage before
// its record goes, so the dollar cap keeps counting it until the provider reports it. A price that
// cannot be read leaves the rest of the day asking the person.
import {
  defaultAccountLimitDeps,
  hoursToday,
  projectedUsd,
  usageToday,
  writeOnAccount,
} from './limit'
import { chargeBoxUsage } from './store'

import type { AccountLimitDeps } from './limit'
import type { BoxAccount, BoxAccountUsage } from './store'
import type { CloudMachine } from '../box-drivers/machines'

export type SettleDeps = Pick<AccountLimitDeps, 'accounts' | 'drivers' | 'now'> & {
  /** Adds to `today` on the usage that was read; false when it changed since. */
  charge: (account: BoxAccount, today: BoxAccountUsage, usd: number | undefined) => Promise<boolean>
}

const defaultSettleDeps = (): SettleDeps => ({
  ...defaultAccountLimitDeps(),
  charge: chargeBoxUsage,
})

/** Now, or the start of the day the account already counts when this server's clock is behind. */
function dayCounted(account: BoxAccount, now: Date) {
  const counted = account.usage?.day

  return counted && counted > now.toISOString().slice(0, 10)
    ? new Date(`${counted}T00:00:00Z`)
    : now
}

/** CloudMachineLifecycleDeps.settle: a machine created today was counted when it was created. */
export function settleEndedMachine(deps: SettleDeps = defaultSettleDeps()) {
  return async (machine: CloudMachine): Promise<void> => {
    if (!machine.accountId || machine.provider === 'instabox') return
    const support = deps.drivers.boxDriver(machine.provider)?.account
    const { teamId, provider, accountId } = machine

    await writeOnAccount(deps, { teamId, provider, accountId }, async (account) => {
      const now = dayCounted(account, deps.now())
      const hours = hoursToday(machine, now)

      if (hours === 0) return true
      const usd = await projectedUsd(support, machine.size, hours)

      return deps.charge(account, usageToday(account, now), usd)
    })
  }
}
