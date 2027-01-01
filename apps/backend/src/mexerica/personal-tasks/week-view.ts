// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The reader's time zone and first day of the week: used to read, never stored.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { timeZone } from './due'

const query = z
  .object({ zone: timeZone, weekStart: z.enum(['0', '1', '2', '3', '4', '5', '6']) })
  .strict()

function known(zone: string) {
  try {
    return Boolean(new Intl.DateTimeFormat('en', { timeZone: zone }))
  } catch {
    return false
  }
}

export function weekView(input: unknown) {
  const parsed = query.safeParse(input)

  if (!parsed.success || !known(parsed.data.zone))
    throw new AppError(400, 'invalid_request', 'Unexpected personal tasks query parameters.')

  return { zone: parsed.data.zone, weekStart: Number(parsed.data.weekStart) }
}
