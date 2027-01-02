// Why a Bot a channel woke could not reply, as one small stable code (MEP-430). The rules are
// the Desktop's (apps/desktop/src/mexerica/turn-failure/reason.ts): each app builds from its own
// folder, so the two copies are held equal by reason.test.ts. Only the code is ever stored.
import { turnFailureCause } from '@/lib/claude-code-preview/openab-acp-errors'
import { classifyPreviewInterruption } from '@/lib/claude-code-preview/preview-transcript'
import { isChromeModelRefused } from '@/mexerica/chrome-extension/model-refusal'

export const REPLY_FAILURE_REASONS = [
  'tools',
  'offline',
  'auth',
  'usage',
  'timeout',
  'opencode_config',
  'no_model',
  'chat_model_incompatible',
  'project_plugins',
  'unknown',
] as const

/** Why a message got no answer, as far as the error says. */
export type FailureReason = (typeof REPLY_FAILURE_REASONS)[number]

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

export const isFailureReason = (value: unknown): value is FailureReason =>
  REPLY_FAILURE_REASONS.includes(value as FailureReason)

/**
 * The code for a failed turn's error: what the Bot's own conversation says about it (the
 * interrupted-turn line) and the error's words, read by the rules above.
 */
export function replyFailureReason(error: unknown): FailureReason {
  // Apps already out know this reason, and it ends in the same advice: choose another model.
  if (isChromeModelRefused(error)) return 'chat_model_incompatible'
  const shown = classifyPreviewInterruption(error, false)
  const words = [shown.message]

  for (let cause = error; cause instanceof Error; cause = cause.cause) words.push(cause.message)

  return failureReason(words.join('\n'), { cause: turnFailureCause(error), reason: shown.reason })
}
