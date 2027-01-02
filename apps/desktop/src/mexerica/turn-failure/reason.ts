import { t } from '../../i18n/index.ts'
import { chatRowIndicator } from '../../lib/runtimeExecution.ts'

import { waitsForMemory } from './memory-wait.ts'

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
  | 'chat_model_incompatible'
  | 'project_plugins'
  | 'unknown'

/** Why a message has no answer yet: it failed, or it waits for memory on its computer. */
export type UnansweredReason = FailureReason | 'memory'

/** What the server already knows about a failed turn (the stored failure line). */
type Hint = { cause?: string; reason?: string }

const PATTERNS: [FailureReason, RegExp][] = [
  [
    'opencode_config',
    /could not validate the effective opencode configuration|app on the bot's computer needs an update/i,
  ],
  ['no_model', /no model chosen: connect an ai or choose a model/i],
  ['project_plugins', /\bOpenCode 1 does not open this project in Mexerica\b/u],
  ['chat_model_incompatible', /^This model does not support chat\. Choose another model\.$/m],
  [
    'tools',
    /no endpoints found[^\n]*tool|does not support tool|tool (?:use|calling) is not supported|tools? (?:are|is) not supported/i,
  ],
  [
    'usage',
    /\b429\b|rate.?limit|usage limit|quota|too many requests|insufficient (?:credits?|balance)|credit balance is too low|prompt tokens limit exceeded/i,
  ],
  [
    'auth',
    /\b40[13]\b|unauthori[sz]ed|forbidden|(?:invalid|incorrect) (?:api[ _-]?key|key|token)|authentication|sign-in is no longer valid|login_required/i,
  ],
  ['timeout', /timed? ?out|timeout|did not respond in time|didn['’]t start answering/i],
  ['offline', /offline|unreachable|connection lost|not connected/i],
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
export function failureText(reason: UnansweredReason): string {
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
        "The app on the bot's computer is too old for this bot to reply. Update the app on that computer.",
      )
    case 'no_model':
      return t(
        'No model is chosen. Connect an AI or choose a model for this Bot, then send the message again.',
      )
    case 'chat_model_incompatible':
      return t('This model does not support chat. Choose another model.')
    case 'project_plugins':
      return t(
        'OpenCode 1 does not open this project in Mexerica, because the project has its own plugins. Move this computer to OpenCode 2 and send your message again, or choose another AI for the Agent.',
      )
    case 'memory':
      return t(
        "The Agent's computer has no free memory right now. These start by themselves when there is room.",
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
): UnansweredReason | undefined {
  if (!snapshot || chatRowIndicator(snapshot, false) !== 'error') return undefined
  if (snapshot.state === 'disconnected') return 'offline'
  if (waitsForMemory(snapshot)) return 'memory'

  return snapshot.phase === 'failed' ? failureReason(outcomeError(snapshot)) : 'unknown'
}
