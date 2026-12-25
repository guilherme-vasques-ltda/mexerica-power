import { SAID } from './words'

import type { Redacted } from './redact'
import type { HandOver as Named } from './router'
import type { TurnLedger } from './turns'

/** What the voice model hands to the server, by the provider's id for each. */

type HandOver = { action?: Named; at: number }

export class HandOvers {
  private readonly tasks = new Map<string, HandOver>()
  latest: string | undefined
  /** Handed over before its words were whole. */
  private pending: string | undefined

  /** False for one already known. */
  add(id: string, action: HandOver['action'], at: number) {
    if (this.tasks.has(id)) return false
    this.tasks.set(id, { action, at })
    this.latest = id

    return true
  }

  /** The id, or null for one of a session that is gone. */
  known(id: string | null) {
    return this.get(id) ? id : null
  }

  /** What the voice model itself named (Gemini), and when it handed it over. */
  get(id: string | null) {
    return this.tasks.get(id ?? '')
  }

  /** How a note about it is told: a voice that already said it is on it does not say so again. */
  toldAs(text: Redacted, id: string | null, ledger: TurnLedger) {
    const at = this.get(id)?.at

    return text === SAID.sent && at !== undefined && ledger.spokeAfter(at)
      ? ('thinking' as const)
      : ('commentary' as const)
  }

  wait(id: string) {
    this.pending = id
  }

  get waiting() {
    return this.pending !== undefined
  }

  /** The one that waits, once. */
  take() {
    const id = this.pending

    this.pending = undefined

    return id
  }

  /** The session they belong to is gone. */
  clear() {
    this.pending = undefined
    this.tasks.clear()
  }
}
