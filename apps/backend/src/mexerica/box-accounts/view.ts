// What the app and the Bot are told about a team's cloud machine accounts and the providers that
// take them. The key never is: no view reads it. An app from before an announced provider ignores
// it, and an account of a provider this server no longer runs is still listed, so it can go.
import { z } from 'zod'

import { BOX_DRIVERS } from '../box-drivers/registry'

import type { BoxAccount } from './store'
import type { BoxDriverRegistry } from '../box-drivers/registry'
import type { BoxDriver } from '../box-drivers/types'

/** Bumped only when an app from before could misread the answer. */
export const BOX_ACCOUNTS_VERSION = 1

export type BoxAccountProvider = {
  id: string
  costNotice: 'auto_recharge' | null
  /** Whether an account may cap what it spends per day in dollars. */
  usdCap: boolean
}

type Drivers = Pick<BoxDriverRegistry, 'boxDriver' | 'boxProviders'>

/** The drivers that take a team's own account. */
export function accountProviders(drivers: Drivers = BOX_DRIVERS): BoxAccountProvider[] {
  return drivers.boxProviders().flatMap(({ id }) => {
    const account = drivers.boxDriver(id)?.account

    return account
      ? [{ id, costNotice: account.costNotice ?? null, usdCap: Boolean(account.spentTodayUsd) }]
      : []
  })
}

export function accountDriver(provider: string, drivers: Drivers = BOX_DRIVERS) {
  const driver = drivers.boxDriver(provider)

  return driver?.account ? (driver as BoxDriver & Required<Pick<BoxDriver, 'account'>>) : undefined
}

export function boxAccountView(account: BoxAccount) {
  return {
    id: account._id,
    provider: account.provider,
    label: account.label,
    limits: account.limits,
    createdAt: account.createdAt.toISOString(),
    ...(account.keyRejectedAt ? { keyRejectedAt: account.keyRejectedAt.toISOString() } : {}),
  }
}

export type BoxAccountView = ReturnType<typeof boxAccountView>

export const limitsSchema = z
  .object({
    maxRunning: z.number().int().min(1).max(20),
    sizes: z.array(z.string().trim().min(1).max(64)).max(20),
    autoStopHours: z.number().int().min(1).max(168),
    createsPerDay: z.number().int().min(1).max(50),
    routing: z
      .object({
        hourlyUsd: z.number().nonnegative().max(10000).optional(),
        latencyMs: z.number().nonnegative().max(3600000).optional(),
        priority: z.number().int().min(0).max(100).optional(),
        automatic: z.boolean().optional(),
      })
      .strict()
      .optional(),
    usdPerDay: z.number().positive().max(10_000).optional(),
  })
  .strict()
