import { AppError } from '@/lib/errors'

import { withDistributedSlackCardLock } from '../slack-decision-lock'

export function writePrototype<T>(id: string, write: (verify: () => Promise<void>) => Promise<T>) {
  return withDistributedSlackCardLock(
    `prototype:${id}`,
    (lease) =>
      write(async () => {
        if (!(await lease.verifyLease()))
          throw new AppError(409, 'pages_conflict', 'The page changed. Reload and try again.')
      }),
    { leaseMs: 120_000, renewIntervalMs: 10_000 },
  )
}
