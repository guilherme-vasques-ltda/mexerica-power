import { t } from '../../i18n/index.ts'
import { chatRowIndicator } from '../../lib/runtimeExecution.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

/** Why a message got no answer, as far as the error says. */
export type FailureReason =
  | 'tools'
  | 'offline'
  | 'auth'
  | 'usage'
  | 'timeout'
  | 'opencode_config'
  | 'no_model'
  | 'no_agent'
  | 'agent_failed'
  | 'unknown'

/** What the server already knows about a failed turn (the stored failure line). */
type Hint = { cause?: string; reason?: string }

const PATTERNS: [FailureReason, RegExp][] = [
  ['opencode_config', /could not validate the effective opencode configuration/i],
  ['no_model', /no model chosen: connect an ai or choose a model/i],
  [
    'tools',
    /no endpoints found[^\n]*tool|does not support tool|tool (?:use|calling) is not supported|tools? (?:are|is) not supported/i,
  ],
  [
    'usage',
    /\b429\b|rate.?limit|usage limit|quota|too many requests|insufficient (?:credits?|balance)/i,
  ],
  [
    'auth',
    /\b40[13]\b|unauthori[sz]ed|forbidden|(?:invalid|incorrect) (?:api[ _-]?key|key|token)|authentication|sign-in is no longer valid|login_required/i,
  ],
  ['timeout', /timed? ?out|timeout|did not respond in time|didn['’]t start answering/i],
  ['offline', /offline|unreachable|connection lost|not connected/i],
  ['no_agent', /agent not found/i],
  ['agent_failed', /failed before it could answer/i],
]

const CAUSES: Record<string, FailureReason> = {
  usage_limit: 'usage',
  auth: 'auth',
  offline: 'offline',
}

/** The reason behind an error text. The server's own classification, when given, wins over the words. */
export function failureReason(text: string, hint: Hint = {}): FailureReason {
  const known = hint.cause ? CAUSES[hint.cause] : undefined
  const found = known ?? PATTERNS.find(([, pattern]) => pattern.test(text))?.[0]

  return found ?? (hint.reason === 'timeout' ? 'timeout' : 'unknown')
}

/** The reason in plain words, in the person's language. Never the provider's or the tool's own text. */
export function failureText(reason: FailureReason): string {
  switch (reason) {
    case 'tools':
      return t('This model does not accept tools. Choose another model.')
    case 'offline':
      return t("The bot's computer is off or not connected.")
    case 'auth':
      return t('The key or the provider was not accepted. Check the key in the settings.')
    case 'usage':
      return t('The usage limit was reached. Try again later.')
    case 'timeout':
      return t('The reply took too long. Try again.')
    case 'opencode_config':
      return t(
        "The app on the bot's computer is too old for the OpenCode installed there. Update the app on that computer.",
      )
    case 'no_model':
      return t(
        'No model is chosen. Connect an AI or choose a model for this Bot, then send the message again.',
      )
    case 'no_agent':
      return t(
        'The agent chosen was not found where the task runs. Choose another agent and try again.',
      )
    case 'agent_failed':
      return t(
        'The agent stopped with an error before answering. Try again or choose another agent.',
      )
    case 'unknown':
      return t('The message could not be answered. Try again.')
  }
}

function outcomeError(snapshot: RuntimeExecution): string {
  const error = (snapshot.lastOutcome as { error?: { message?: unknown } } | null | undefined)
    ?.error

  return typeof error?.message === 'string' ? error.message : ''
}

/** Why a Bot's run shows the alert in the chat list, or undefined while it shows none. */
export function runtimeFailureReason(
  snapshot: RuntimeExecution | undefined,
): FailureReason | undefined {
  if (!snapshot || chatRowIndicator(snapshot, false) !== 'error') return undefined
  if (snapshot.state === 'disconnected') return 'offline'

  return snapshot.phase === 'failed' ? failureReason(outcomeError(snapshot)) : 'unknown'
}
