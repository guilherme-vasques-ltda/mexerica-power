// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { record } from '../berga/history-parts'

import type { UIMessage } from 'ai'

const saved = z.object({ id: z.uuid(), version: z.number().int().positive().safe() })

export function driveWrite(name: string) {
  return name === 'bot_documents_create' || name === 'bot_documents_patch'
}

/** The one part of a Drive write's result that is kept: which document, and which version. */
export function savedDocument(output: unknown) {
  const result = record(output)

  return saved.safeParse((result?.document ? result : written(result))?.document).data
}

/** Pi reports the tool's answer as MCP sends it, with the same JSON as text. */
function written(result: ReturnType<typeof record>) {
  const content: unknown = result?.content
  const text = record(Array.isArray(content) ? (content[0] as unknown) : null)?.text

  try {
    return record(JSON.parse(String(text)))
  } catch {
    return null
  }
}

function toolNameOf({ type, toolName }: Record<string, unknown>) {
  if (type === 'tool') return String(toolName)

  return typeof type === 'string' && type.startsWith('tool-') ? type.slice(5) : ''
}

// A receipt can identify a candidate, never authorize a read. Do not fall back to
// an older document when the latest successful save can no longer be verified.
export function lastEdit(prior: UIMessage[]) {
  for (let i = prior.length - 1; i >= 0; i--) {
    const message = prior[i]

    if (message?.role !== 'assistant') continue
    for (let j = message.parts.length - 1; j >= 0; j--) {
      const part = record(message.parts[j])

      // A message of this session says `tool-<name>`; one read from the transcript, `toolName`.
      if (!part || !driveWrite(toolNameOf(part)) || part.state !== 'output-available') continue
      const result = record(part.output)

      if (result?.isError || part.errorText) continue

      return savedDocument(result)
    }
  }
}
