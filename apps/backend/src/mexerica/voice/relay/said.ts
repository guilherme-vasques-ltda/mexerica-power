import { bareAnswer } from './consent'

import type { Utterance } from './turns'

/** What was said within this long of the last words belongs to the same request. */
const SAME_REQUEST_MS = 6_000

/** What the person said and no request took yet, oldest first: one request may come in pieces. */
export class Unsent {
  private pieces: Utterance[] = []

  add(utterance: Utterance) {
    const before = this.pieces.at(-1)

    if (before && utterance.endedAt - before.endedAt > SAME_REQUEST_MS) this.clear()
    if (!utterance.echo) this.pieces.push(utterance)
  }

  clear() {
    this.pieces = []
  }

  /** The words `upTo` gives if what is being said now ends as it is. */
  soFar(text: string, now: number) {
    const last = this.pieces.at(-1)
    const kept = last && now - last.endedAt <= SAME_REQUEST_MS ? this.pieces : []

    return bareAnswer(text) ? [text] : [...kept.map((piece) => piece.text), text]
  }

  /**
   * The words this utterance ends: itself alone when it is a yes or a no, or else every piece, but
   * for what came before a card was read (`readAt`), which is no answer to it nor part of what is
   * asked after it.
   */
  upTo(utterance: Utterance, readAt = -Infinity) {
    const since = this.pieces.filter(({ endedAt }) => endedAt >= readAt)

    return utterance.echo || bareAnswer(utterance.text) || since.length === 0 ? [utterance] : since
  }
}
