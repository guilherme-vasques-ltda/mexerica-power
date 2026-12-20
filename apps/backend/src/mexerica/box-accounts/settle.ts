// When a machine from before today ends, what it ran up today stays on its account's usage before
// its record goes, so the dollar cap keeps counting it until the provider reports it. A price that
// cannot be read leaves the rest of the day asking the person.
import {
  defaultAccountLimitDeps,
  hoursToday,
  projectedUsd,
  reserveOnAccount,
  usageToday,
} from './limit'

import type { AccountLimitDeps } from './limit'
import type { CloudMachine } from '../box-drivers/machines'

/** CloudMachineLifecycleDeps.settle: a machine created today was counted when it was created. */
export function settleEndedMachine(deps: AccountLimitDeps = defaultAccountLimitDeps()) {
  return async (machine: CloudMachine): Promise<void> => {
    if (!machine.accountId || machine.provider === 'instabox') return
    const now = deps.now()
    const hours = hoursToday(machine, now)

    if (hours === 0) return
    const support = deps.drivers.boxDriver(machine.provider)?.account
    const usd = await projectedUsd(support, machine.size, hours)
    const { teamId, provider, accountId } = machine

    await reserveOnAccount(deps, { teamId, provider, accountId }, async (account) => {
      const usage = usageToday(account, now)

      return {
        ...usage,
        usd: usage.usd + (usd ?? 0),
        ...(usd === undefined ? { unmeasured: true } : {}),
        rev: usage.rev + 1,
      }
    })
  }
}
