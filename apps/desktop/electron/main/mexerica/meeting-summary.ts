// The summary of a recording on a model the person connected with their own key, asked from this
// computer when the server has no AI of theirs that can do it.
import {
  MEETING_SUMMARY_SYSTEM,
  meetingSummaryPrompt,
  readMeetingSummary,
} from '../../../../../packages/personal-areas/src/meeting-summary.ts'
import { redactText } from '../../../../../packages/redaction/src/redact.ts'

import { isClaudeCodeSignIn } from './claude-credential.ts'
import { askCard } from './vision/request.ts'

import type { MeetingSummary } from '../../../../../packages/personal-areas/src/meeting-summary.ts'
import type { VisionCard, VisionSession } from './vision/cards.ts'

type Options = {
  session: () => VisionSession | null
  cards: (session: VisionSession) => Pick<VisionCard, 'provider' | 'type' | 'baseUrl' | 'readKey'>[]
  send?: typeof fetch
  timeoutMs?: number
}

/** Room for a model that thinks before it answers. */
const MAX_TOKENS = 8_000

/** The checked summary, `none` when no key is connected, or null when the model gave no usable one. */
export function createMeetingSummary({
  session,
  cards,
  send = fetch,
  timeoutMs = 85_000,
}: Options) {
  return async (
    userId: string,
    transcript: string,
    locale: string,
  ): Promise<MeetingSummary | 'none' | null> => {
    const owner = session()

    if (!owner || owner.userId !== userId) return 'none'
    const signal = AbortSignal.any([owner.signal, AbortSignal.timeout(timeoutMs)])
    const words = redactText(transcript)

    for (const card of cards(owner)) {
      const model = card.provider.models[0]
      const key = model ? await card.readKey().catch(() => null) : null

      if (!model || !key || isClaudeCodeSignIn(key)) continue
      const reply = await askCard(
        card,
        {
          model,
          system: MEETING_SUMMARY_SYSTEM,
          content: meetingSummaryPrompt(words, locale),
          maxTokens: MAX_TOKENS,
        },
        key,
        signal,
        send,
      ).catch(() => null)

      // One paid question at most: a bad answer is not asked again somewhere else.
      return reply && !signal.aborted ? readMeetingSummary(reply, words) : null
    }

    return 'none'
  }
}
