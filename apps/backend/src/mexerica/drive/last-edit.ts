// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { record } from '../berga/history-parts'

import type { UIMessage } from 'ai'

const saved = z.object({ id: z.uuid(), version: z.number().int().positive().safe() })

export function driveWrite(name: string) {
  return name === 'bot_documents_create' || name === 'bot_documents_patch'
}

// Keep only the opaque reference in a transcript. Recheck access at recovery.
export function driveReceipt(output: unknown) {
  const result = record(output)

  return result?.isError ? undefined : saved.safeParse(result?.document).data
}

function successfulWrite(value: unknown) {
  const part = record(value)

  if (!part || typeof part.type !== 'string' || !part.type.startsWith('tool-')) return
  if (!driveWrite(part.type.slice(5)) || part.state !== 'output-available') return
  if (!record(part.output)?.isError && !part.errorText) return part
}

// Parallel calls appear in start order. Compare finishes only within one reply,
// retaining transcript order on a tie or if the clocks are incomplete.
function latestWrite(message: UIMessage) {
  let last
  let latest
  let finish = 0
  let complete = true

  for (const value of message.parts) {
    const part = successfulWrite(value)

    if (!part) continue
    last = part
    const time = part.completedAt

    if (typeof time !== 'number' || !Number.isSafeInteger(time) || time <= 0) complete = false
    else if (time >= finish) {
      latest = part
      finish = time
    }
  }

  return complete ? latest : last
}

// Never substitute an older document when the latest receipt cannot be verified.
export function lastEdit(prior: UIMessage[]) {
  for (let i = prior.length - 1; i >= 0; i--) {
    const message = prior[i]

    if (message?.role !== 'assistant') continue
    const part = latestWrite(message)

    if (part) return driveReceipt(part.output)
  }
}
