// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { withoutBotInstructions } from '@/mexerica/chat-settings/self-change-privacy'
import { driveWrite, savedDocument } from '@/mexerica/drive/last-edit'
import { namelessResult } from '@/mexerica/saved-answers/mark'

/**
 * Tools whose result a client reads back out of a stored transcript, to draw
 * the card for a Plan, a chart, or a thread (its id and the agent it ran on),
 * or to tell which request a question's card asked, so its answer finds it.
 *
 * Every other result is only a record of what the agent saw while it worked.
 * The runtime keeps its own copy for the model, so ours served nothing but a
 * collapsed "Output" section — and file dumps and base64 screenshots made a
 * transcript megabytes that every open had to download.
 */
const STORED_OUTPUT_TOOLS = new Set([
  'plan',
  'plan_create',
  'request_user_decision',
  'database_change_propose',
  'render_chart',
  'render_ui',
  'create_thread',
  'send_message_to_thread',
  // Mexerica: opens the analysis of the Mac it names.
  'berga_disk_space',
  // Mexerica: says which kept answer was used, never by name who kept it.
  'use_saved_answer',
  // Mexerica: names the request its card follows.
  'berga_delegate',
])

export function toolNameOf(part: Record<string, unknown>): string | null {
  if (typeof part.toolName === 'string') return part.toolName
  if (typeof part.type === 'string' && part.type.startsWith('tool-')) return part.type.slice(5)

  return null
}

/** A message stored before a tool's instructions were left out is read without them too. */
export function withoutStoredInstructions<T extends { parts: unknown[] }>(message: T): T {
  if (!Array.isArray(message.parts)) return message

  return {
    ...message,
    parts: message.parts.map((part) =>
      part && typeof part === 'object'
        ? withoutBotInstructions(
            part as Record<string, unknown>,
            toolNameOf(part as Record<string, unknown>),
          )
        : part,
    ),
  }
}

/** A tool keeps its state and error; only the result body is left out. */
export function withoutToolOutputs(parts: unknown[]): unknown[] {
  return parts.map((part) => {
    if (!part || typeof part !== 'object') return part
    const shown = withoutBotInstructions(
      part as Record<string, unknown>,
      toolNameOf(part as Record<string, unknown>),
    )
    const { output, ...rest } = shown
    const toolName = toolNameOf(rest)

    if (toolName === 'use_saved_answer' && output !== undefined)
      return { ...rest, output: namelessResult(output) }
    // Mexerica: a later session is reminded of the last document saved, never of what is in it.
    if (toolName !== null && driveWrite(toolName)) {
      const document =
        rest.state !== 'output-error' && !rest.errorText ? savedDocument(output) : undefined

      return document ? { ...rest, output: { document } } : rest
    }
    if (output === undefined || toolName === null || STORED_OUTPUT_TOOLS.has(toolName)) return shown

    return rest
  })
}
