import { forProvider } from './redact'

import type { Redacted } from './redact'

/** One thing said in the call, as a new provider session is told it. */
export type SaidBefore = { speaker: 'person' | 'operator'; text: Redacted }

/** GPT-Live takes 128 messages and 8,192 tokens of history: the latest that surely fit. */
const TURNS_MAX = 60
const CHARS_MAX = 8_000

/**
 * What was said aloud in this call, by both sides, kept only in memory while it lasts: the text a
 * session that replaces a lost one starts from. It holds nothing of the chat, the Bot or a tool
 * beyond what the voice said of them, and leaves here redacted as everything a provider gets.
 */
export class CallHistory {
  private turns: { speaker: SaidBefore['speaker']; text: string }[] = []

  add(speaker: SaidBefore['speaker'], text: string) {
    const last = this.turns.at(-1)

    if (last?.speaker === speaker) last.text += text
    else this.turns = [...this.turns.slice(1 - TURNS_MAX), { speaker, text }]
  }

  async latest(): Promise<SaidBefore[]> {
    const said: SaidBefore[] = []
    let chars = 0

    for (const { speaker, text } of this.turns.toReversed()) {
      const clean = await forProvider(text.trim(), 'message')

      chars += clean.length
      if (chars > CHARS_MAX) break
      if (clean) said.unshift({ speaker, text: clean })
    }

    return said
  }
}
