import { t } from '../../i18n/index.ts'

import type { BergaRequest } from './contract.ts'

/** Show only reported activity. A future, paused, failed or held step isn't working. */
export function requestActivity(request: BergaRequest): string {
  if (
    !request.canStop ||
    request.pause?.state === 'paused' ||
    !['running', 'working', 'attention'].includes(request.status)
  )
    return ''

  let working = 0
  let waiting = 0

  for (const step of request.steps) {
    if (step.outcome) continue
    if (step.status === 'waiting' || step.status === 'attention') waiting += 1
    else if (!step.usageHeld && (step.status === 'running' || step.status === 'working'))
      working += 1
  }

  return [
    working > 0 && t('{count} in progress', { count: working }),
    waiting > 0 && t('{count} awaiting a response', { count: waiting }),
  ]
    .filter(Boolean)
    .join(' · ')
}
