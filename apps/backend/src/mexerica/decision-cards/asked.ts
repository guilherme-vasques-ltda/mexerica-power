// What an approval card asked, kept with the card once it expires, when the runtime drops the
// request. Recognized keys are masked, and only the person the card waits for reads it.
import { redactSecrets } from '@/lib/secrets/scan'
import { UNNAMED } from '@/mexerica/dispatched-tool/permission-name'

import type { PreviewToolCall } from '@/lib/claude-code-preview/decision-waiter'

export type AskedAction = {
  /** The call's own title, as the agent or the server wrote it. */
  title?: string
  /** What the agent said the call is for. */
  description?: string
  command?: string
  /** Any other input, as JSON text. */
  input?: string
}

const LINE_MAX = 300
const INPUT_MAX = 2000

async function masked(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim()) return undefined
  const { redacted } = await redactSecrets(value.trim())

  return redacted.length > max ? `${redacted.slice(0, max - 1)}…` : redacted
}

export async function askedAction(
  toolCall: PreviewToolCall | undefined,
): Promise<AskedAction | undefined> {
  if (!toolCall) return undefined
  const { title, input } = toolCall
  const fields = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const command = await masked(fields.command, INPUT_MAX)
  const text = typeof input === 'string' ? input : JSON.stringify(input)
  const asked = {
    title: title === UNNAMED ? undefined : await masked(title, LINE_MAX),
    description: await masked(fields.description, LINE_MAX),
    command,
    input: command || text === '{}' ? undefined : await masked(text, INPUT_MAX),
  }
  const known = Object.entries(asked).filter(([, value]) => value !== undefined)

  return known.length > 0 ? Object.fromEntries(known) : undefined
}
