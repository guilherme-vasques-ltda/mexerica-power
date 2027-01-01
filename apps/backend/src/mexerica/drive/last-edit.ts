// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { record } from '../berga/history-parts'

import type { UIMessage } from 'ai'

const saved = z.object({ id: z.uuid(), version: z.number().int().positive().safe() })

export function driveWrite(name: string) {
  return name === 'bot_documents_create' || name === 'bot_documents_patch'
}

// A receipt can identify a candidate, never authorize a read. Do not fall back to
// an older document when the latest successful save can no longer be verified.
export function lastEdit(prior: UIMessage[]) {
  for (let i = prior.length - 1; i >= 0; i--) {
    const message = prior[i]

    if (message?.role !== 'assistant') continue
    for (let j = message.parts.length - 1; j >= 0; j--) {
      const part = record(message.parts[j])

      if (!part || typeof part.type !== 'string' || !part.type.startsWith('tool-')) continue
      if (!driveWrite(part.type.slice(5)) || part.state !== 'output-available') continue
      const result = record(part.output)

      if (result?.isError || part.errorText) continue

      return saved.safeParse(result?.document).data
    }
  }
}
