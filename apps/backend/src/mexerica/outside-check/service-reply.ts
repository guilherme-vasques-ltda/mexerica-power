// What the Bot reads from the person's own mail, files and calendar.
import { textsOf } from '@/mexerica/outside-signals/tool-result'

import { MODEL_CHECK_WARNING } from './warning'
import { readCheck } from './wiring'

import type { ReadCheck } from './wiring'

/** A `warning` field for the answer, when part of the data reads like an order. */
export async function serviceWarning(
  data: unknown,
  { sid, sub, own }: { sid: string; sub: string; own: string },
  check: ReadCheck = readCheck({ sessionId: sid, userId: sub, conversationOwnerUserId: own }),
): Promise<{ warning?: string }> {
  if (!data || !(await check.on()) || !(await check.suspicious(textsOf(data)))) return {}

  return { warning: MODEL_CHECK_WARNING }
}
