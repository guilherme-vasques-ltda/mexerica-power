// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { startWithinLimit } from './box-instabox-limit'
import { admitStart } from './box-start-admission'

import type { BoxAccountRef } from './box-instabox-account'

/**
 * Starts a machine; only the deployment's account counts against the team's vCPU limit. A start
 * asked on someone's behalf checks again, under the team's start lease, that it may run.
 */
export function startBox<T>(
  box: BoxAccountRef,
  starting: { vcpus: number } | { sandboxId: string },
  start: () => Promise<T>,
): Promise<T> {
  const admitted = () => admitStart().then(start)

  return box.accountId ? admitted() : startWithinLimit(box.teamId, starting, admitted)
}
