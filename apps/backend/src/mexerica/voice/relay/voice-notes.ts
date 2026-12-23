import type { Redacted } from './redact'
import type { Clock } from './turns'
import type { Upstream } from './upstream/types'

type How = 'commentary' | 'thinking'
type Kept = { text: Redacted; at: number; id?: string; taken?: true; spoke?: true }

/** A note the voice did not say by now is old news. */
const KEPT_MS = 60_000

/**
 * What the server tells the voice model, kept until it was said: a provider session that is lost
 * may take a result with it, so the next one is told again what nobody heard. Telling is all it
 * does: a note told twice repeats words, never an action.
 */
export class VoiceNotes {
  /** The provider session is gone and the next one is not open yet. */
  lost = false
  private tell: Upstream['tell']
  private kept: Kept[] = []
  /** What the next session is told first. */
  private back: Redacted | undefined

  constructor(private readonly clock: Clock) {}

  attach(tell: NonNullable<Upstream['tell']>) {
    this.tell = tell
  }

  say(text: Redacted, how: How, delegation: string | null) {
    const id = this.lost ? undefined : this.tell?.(text, how, delegation)

    if (how === 'commentary') this.kept.push({ text, at: this.clock.now(), id })

    return id
  }

  /** A card is read again from the conversation, never from here. */
  once(text: Redacted) {
    return this.lost ? undefined : this.tell?.(text, 'commentary', null)
  }

  taken(id: string) {
    for (const note of this.kept) if (note.id === id) note.taken = true
  }

  /** The voice speaks; `going` when it already was: a new sentence means the last one was heard. */
  spoke(going: boolean) {
    if (!going) this.forgetSaid()
    for (const note of this.kept) if (note.taken) note.spoke = true
  }

  lose(talking: boolean, back: Redacted) {
    this.back = back
    if (!talking) this.forgetSaid()
    this.lost = true
  }

  /** The new session is open: first that the line is back, then what was not heard. */
  resume() {
    const since = this.clock.now() - KEPT_MS
    const again = this.kept.filter(({ at }) => at >= since)

    this.lost = false
    this.kept = []
    if (this.back) this.once(this.back)
    for (const { text } of again) this.say(text, 'commentary', null)
  }

  private forgetSaid() {
    const since = this.clock.now() - KEPT_MS

    this.kept = this.kept.filter(({ spoke, at }) => !spoke && at >= since)
  }
}
