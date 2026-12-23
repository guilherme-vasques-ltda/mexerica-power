// What the Bot reads from the person's own mail, files and calendar.
import { detectOutsideSignals } from '@/mexerica/outside-signals/detect'
import { textsOf } from '@/mexerica/outside-signals/tool-result'

import { MODEL_CHECK_WARNING } from './warning'
import { readCheck } from './wiring'

import type { ReadCheck } from './wiring'

/** A `warning` field for the answer, when a model takes part of the data for an order. */
export async function serviceWarning(
  data: unknown,
  { sid, sub, own }: { sid: string; sub: string; own: string },
  check: ReadCheck = readCheck({ sessionId: sid, userId: sub, conversationOwnerUserId: own }),
): Promise<{ warning?: string }> {
  if (!data || !(await check.on())) return {}
  const text = textsOf(data)

  if (detectOutsideSignals(text).length > 0 || !(await check.suspicious(text))) return {}

  return { warning: MODEL_CHECK_WARNING }
}
