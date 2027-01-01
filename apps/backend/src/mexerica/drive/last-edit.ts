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

  if (result?.isError) return undefined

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

// A message of this session says `tool-<name>`; one read from the transcript, `toolName`.
function toolNameOf({ type, toolName }: Record<string, unknown>) {
  if (type === 'tool') return String(toolName)

  return typeof type === 'string' && type.startsWith('tool-') ? type.slice(5) : ''
}

function successfulWrite(value: unknown) {
  const part = record(value)

  if (!part || !driveWrite(toolNameOf(part)) || part.state !== 'output-available') return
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

    if (part) return savedDocument(part.output)
  }
}
