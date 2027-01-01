import { generalAccessValues } from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'

import { fromSignedInApp } from '../owner-typed'

import type { GeneralAccess } from '@/lib/agent/db/access'

/** Who sees a new channel, when the request says; only a signed-in person shows one to the team. */
export function requestedChannelAccess(
  c: Parameters<typeof fromSignedInApp>[0],
  value: unknown,
): GeneralAccess | undefined {
  if (value === undefined) return undefined
  const allowed = generalAccessValues({ kind: 'channel' })
  const access = allowed.find((option) => option === value)

  if (!access)
    throw new AppError(
      400,
      'invalid_request',
      `generalAccess must be one of: ${allowed.join(', ')}`,
    )
  if (access !== 'none' && !fromSignedInApp(c))
    throw new AppError(
      403,
      'session_required',
      'Only a signed-in person can open a channel to the team',
    )

  return access
}
