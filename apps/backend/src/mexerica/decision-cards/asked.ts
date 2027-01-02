// What an approval card asked, kept with the card once it expires, when the runtime drops the
// request. Recognized keys are masked, and only the person the card waits for reads it.
import { redactSecrets } from '@/lib/secrets/scan'
import { UNNAMED } from '@/mexerica/dispatched-tool/permission-name'
import { withoutSecrets } from '@/mexerica/secret-values'

import type { PreviewToolCall } from '@/lib/claude-code-preview/decision-waiter'
import type { PaymentDetails } from '../payment-card/details'

export type AskedAction = {
  /** The call's own title, as the agent or the server wrote it. */
  title?: string
  /** What the agent said the call is for. */
  description?: string
  command?: string
  /** The rest of the input, as JSON text. */
  input?: string
  /** What it would pay, already without secrets. */
  payment?: PaymentDetails
  /** What the card warns of. */
  risk?: NonNullable<PreviewToolCall['risk']>
}

const LINE_MAX = 300
const INPUT_MAX = 2000

/** Values a command line takes beside a flag, with no name of their own to tell them by. */
const FLAG_VALUES = [
  { of: /\b(?:mysql|mariadb)/u, value: /(\s-p)(?:'[^']*'|"[^"]*"|[^\s'";|&]+)/gu },
  { of: /\bsshpass\b/u, value: /(\s-p\s?)(?:'[^']*'|"[^"]*"|[^\s'";|&]+)/gu },
  { of: /\bcurl\b/u, value: /(\s(?:-u|--user|--proxy-user)[\s=]?'[^:']+:)[^']+/gu },
  { of: /\bcurl\b/u, value: /(\s(?:-u|--user|--proxy-user)[\s=]?"[^:"]+:)[^"]+/gu },
  { of: /\bcurl\b/u, value: /(\s(?:-u|--user|--proxy-user)[\s=]?['"]?[^\s:'"]+:)[^\s'"]+/gu },
]

async function masked(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim()) return undefined
  const { redacted: known } = await redactSecrets(value.trim())
  const redacted = FLAG_VALUES.reduce(
    (text, { of, value: flag }) => (of.test(text) ? text.replace(flag, '$1[REDACTED]') : text),
    known,
  )

  return redacted.length > max ? `${redacted.slice(0, max - 1)}…` : redacted
}

export async function askedAction(
  toolCall: PreviewToolCall | undefined,
): Promise<AskedAction | undefined> {
  if (!toolCall) return undefined
  const { title, input } = toolCall
  const fields = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const { command, description, ...others } = fields
  const rest = typeof command === 'string' ? others : input
  // Field by field and then whole: a value may hold JSON of its own, and a field's name tells some keys.
  const safe = await withoutSecrets(rest)
  const text = typeof safe === 'string' ? safe : JSON.stringify(safe)
  const asked = {
    title: title === UNNAMED ? undefined : await masked(title, LINE_MAX),
    description: await masked(description, LINE_MAX),
    command: await masked(command, INPUT_MAX),
    input: text === '{}' ? undefined : await masked(text, INPUT_MAX),
    payment: toolCall.payment,
    risk: toolCall.risk,
  }
  const known = Object.entries(asked).filter(([, value]) => value !== undefined)

  return known.length > 0 ? Object.fromEntries(known) : undefined
}
