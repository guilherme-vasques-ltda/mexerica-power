import { isShuttingDown } from '@/lib/lifecycle'
import { claimRun } from '@/lib/redis'
import { logError } from '@/lib/observability'

import { advancePendingCheckouts } from '../cloud-checkout/worker'
import { notifyAvailableCloudMachines } from '../cloud-customer/notify-me'
import { sendCloudRetentionEmails } from '../cloud-customer/retention-notices'
import { advancePendingBillingActions } from '../cloud-commerce/billing-action-processing'

import type { CloudSaleRuntime } from './types'
import type { SalePorts } from '../cloud-checkout/ports'

export const CLOUD_SALE_SWEEP_MS = 60_000
const CLAIM_MS = CLOUD_SALE_SWEEP_MS - 5_000
const CLAIM_KEY = 'mexerica:cloud-sale-worker'

export type CloudSaleWorkerDeps = {
  claim: typeof claimRun
  now: () => Date
  isShuttingDown: () => boolean
  tasks: readonly (() => Promise<unknown>)[]
  report: (error: unknown) => void
}

export async function runCloudSalePass(deps: CloudSaleWorkerDeps): Promise<boolean> {
  if (deps.isShuttingDown() || !(await deps.claim(CLAIM_KEY, CLAIM_MS))) return false

  for (const task of deps.tasks) {
    try {
      await task()
    } catch (error) {
      deps.report(error)
    }
  }

  return true
}

export function startCloudSaleWorker(
  ports: SalePorts,
  sale: Pick<CloudSaleRuntime, 'keepMs' | 'remindBeforeMs' | 'renewalPass' | 'deliveryPass'>,
  overrides: Partial<CloudSaleWorkerDeps> = {},
) {
  const now = overrides.now ?? (() => new Date())
  const tasks = overrides.tasks ?? [
    () => advancePendingBillingActions(ports, now(), sale.keepMs),
    () => advancePendingCheckouts(ports, now()),
    () => sale.renewalPass(now()),
    () => sale.deliveryPass(now()),
    () => notifyAvailableCloudMachines(now()),
    () => sendCloudRetentionEmails(ports, sale.remindBeforeMs, sale.keepMs, now()),
  ]
  const deps: CloudSaleWorkerDeps = {
    claim: overrides.claim ?? claimRun,
    now,
    isShuttingDown: overrides.isShuttingDown ?? isShuttingDown,
    tasks,
    report:
      overrides.report ?? ((error) => logError('mexerica.cloud_sale.worker_pass_failed', error)),
  }
  let stopped = false
  let running = false
  let inFlight: Promise<void> | undefined

  const run = async () => {
    if (stopped || running || deps.isShuttingDown()) return
    running = true
    inFlight = runCloudSalePass(deps)
      .then(() => undefined)
      .catch(deps.report)
      .finally(() => {
        running = false
      })
    await inFlight
  }
  const timer = setInterval(() => void run(), CLOUD_SALE_SWEEP_MS)

  timer.unref()
  void run()

  return async () => {
    stopped = true
    clearInterval(timer)
    await inFlight
  }
}
