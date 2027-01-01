// What the Bot reads from the person's own mail, files and calendar.
import { textsOf } from '@/mexerica/outside-signals/tool-result'

import { MODEL_CHECK_WARNING } from './warning'
import { readCheck } from './wiring'

import type { ReadFrom } from '@/mexerica/destinations/store'
import type { ReadCheck } from './wiring'

function fromOf(tool: string): ReadFrom {
  if (/gmail|outlook/iu.test(tool)) return 'mail'

  return /drive|docs|sheets|dropbox/iu.test(tool) ? 'file' : 'service'
}

/** A `warning` field for the answer, when part of the data reads like an order. */
export async function serviceWarning(
  data: unknown,
  { sid, sub, own }: { sid: string; sub: string; own: string },
  /** The tool or service that answered. */
  tool = '',
  check: ReadCheck = readCheck({ sessionId: sid, userId: sub, conversationOwnerUserId: own }),
): Promise<{ warning?: string }> {
  if (!data || !check.on()) return {}
  await check.noteAddresses(data, fromOf(tool), /contacts?(?:_|$)|people/iu.test(tool))
  if (!(await check.suspicious(textsOf(data)))) return {}

  return { warning: MODEL_CHECK_WARNING }
}
