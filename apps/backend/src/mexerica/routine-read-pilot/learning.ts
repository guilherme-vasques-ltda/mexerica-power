const DAY = 86_400_000
const LEARNING_VALIDITY = 15 * DAY
const HISTORY_VALIDITY = 30 * DAY
const HISTORY_LIMIT = 20

export type Lookup = 'calendar' | 'tasks'
export type Step = Lookup | 'other'

export function isLookup(step: Step): step is Lookup {
  return step === 'calendar' || step === 'tasks'
}

export type Settings = Readonly<{
  team: string
  owner: string
  routine: string
  account: string
  authorization: string
  source: string
  instruction: string
  schedule: string
  timeZone: string
}>
export type Fire = Readonly<{
  kind: 'scheduled' | 'manual' | 'event' | 'webhook'
  id: string
  slot: number
}>

type Change = 'account' | 'authorization' | 'source' | 'instruction' | 'schedule' | 'timeZone'
const CHECKED_SETTINGS: readonly Change[] = [
  'account',
  'authorization',
  'source',
  'instruction',
  'schedule',
  'timeZone',
]

export type HistoryEvent =
  | { at: number; slot: number; lookup: Lookup; status: 'prepared' }
  | {
      at: number
      slot: number
      lookup: Lookup
      status: 'discarded'
      reason: 'stale' | 'source-unavailable' | 'access-changed' | 'not-requested'
    }
  | {
      at: number
      status: 'discarded'
      reason: Change | 'expired' | 'disabled' | 'sequence-changed'
    }

type Proposal = {
  id: number
  routine: string
  account: string
  lookups: readonly Lookup[]
  expiresAt: number
}

type Observation = { expiresAt: number; lookups: Lookup[] }

export function sameSettings(left: Settings, right: Settings): boolean {
  return sameRoutine(left, right) && CHECKED_SETTINGS.every((key) => left[key] === right[key])
}

function sameRoutine(left: Settings, right: Settings): boolean {
  return left.team === right.team && left.owner === right.owner && left.routine === right.routine
}

function commonPrefix(previous: readonly Lookup[], current: readonly Lookup[]): Lookup[] {
  const common: Lookup[] = []

  for (const lookup of current) {
    if (previous[common.length] !== lookup) break
    common.push(lookup)
  }

  return common
}

/** Memory-only state for one fictitious routine. A run contributes only its leading lookups. */
export class ReadLearning {
  #settings: Settings
  #mode: 'observing' | 'accepted' | 'off' = 'observing'
  #last?: Observation
  #proposal?: Proposal
  #lastPreparedSlot = -Infinity
  #lastCompletedSlot = -Infinity
  #lastCompletedId?: string
  #nextId = 0
  #history: HistoryEvent[] = []

  constructor(settings: Settings) {
    this.#settings = { ...settings }
  }

  #reset() {
    if (this.#mode !== 'off') this.#mode = 'observing'
    this.#last = undefined
    this.#proposal = undefined
  }

  // A foreign routine never reads or changes this routine's experiment.
  refresh(live: Settings, now: number, allowed?: readonly Lookup[]): boolean {
    if (!sameRoutine(this.#settings, live)) return false
    const changed = CHECKED_SETTINGS.find((key) => this.#settings[key] !== live[key])
    const learned = this.#proposal?.lookups ?? this.#last?.lookups
    const revoked = allowed && learned?.some((lookup) => !allowed.includes(lookup))
    const expired = (this.#proposal?.expiresAt ?? this.#last?.expiresAt ?? Infinity) <= now
    const invalid = changed ?? (revoked ? 'authorization' : undefined)

    if (invalid || expired) {
      if (this.#proposal || (invalid && this.#last)) {
        this.#record({ at: now, status: 'discarded', reason: invalid ?? 'expired' })
      }
      this.#settings = { ...live }
      this.#reset()
    }

    return true
  }

  completed(live: Settings, fire: Fire, steps: readonly Step[], now: number): void {
    if (
      !this.refresh(live, now) ||
      this.#mode === 'off' ||
      !scheduled(fire, now) ||
      fire.slot <= this.#lastCompletedSlot ||
      fire.id === this.#lastCompletedId
    )
      return

    const lookups: Lookup[] = []

    for (const step of steps) {
      if (!isLookup(step) || lookups.includes(step)) break
      lookups.push(step)
    }

    this.#lastCompletedSlot = fire.slot
    this.#lastCompletedId = fire.id
    const common = this.#last ? commonPrefix(this.#last.lookups, lookups) : []

    if (this.#mode === 'accepted' && this.#proposal) {
      const matching = commonPrefix(this.#proposal.lookups, lookups)

      if (matching.length === this.#proposal.lookups.length) return
      this.#record({ at: now, status: 'discarded', reason: 'sequence-changed' })
      this.#reset()
    }
    this.#last = { lookups, expiresAt: now + LEARNING_VALIDITY }
    this.#proposal = common.length
      ? {
          id: ++this.#nextId,
          routine: live.routine,
          account: live.account,
          lookups: common,
          expiresAt: this.#last.expiresAt,
        }
      : undefined
  }

  proposal(live: Settings, now: number): Proposal | undefined {
    if (!this.refresh(live, now) || this.#mode !== 'observing' || !this.#proposal) return

    return { ...this.#proposal, lookups: [...this.#proposal.lookups] }
  }

  accept(live: Settings, id: number, now: number): boolean {
    if (this.proposal(live, now)?.id !== id) return false
    this.#mode = 'accepted'

    return true
  }

  claim(live: Settings, fire: Fire, now: number): Proposal | undefined {
    if (
      !this.refresh(live, now) ||
      this.#mode !== 'accepted' ||
      !this.#proposal ||
      !scheduled(fire, now) ||
      fire.slot <= Math.max(this.#lastCompletedSlot, this.#lastPreparedSlot)
    )
      return

    this.#lastPreparedSlot = fire.slot

    return { ...this.#proposal, lookups: [...this.#proposal.lookups] }
  }

  accepted(live: Settings, id: number, now: number): boolean {
    return this.refresh(live, now) && this.#mode === 'accepted' && this.#proposal?.id === id
  }

  disable(live: Settings, now: number): void {
    if (!this.refresh(live, now) || this.#mode === 'off') return
    if (this.#proposal) this.#record({ at: now, status: 'discarded', reason: 'disabled' })
    this.#mode = 'off'
    this.#reset()
  }

  forget(live: Settings, now: number): void {
    if (!this.refresh(live, now)) return
    this.disable(live, now)
    this.#history = []
    this.#lastCompletedId = undefined
    this.#lastCompletedSlot = -Infinity
    this.#lastPreparedSlot = -Infinity
  }

  record(live: Settings, event: Extract<HistoryEvent, { lookup: Lookup }>): void {
    if (this.refresh(live, event.at) && this.#mode !== 'off') this.#record(event)
  }

  #record(event: HistoryEvent): void {
    this.#history = [...this.#history.slice(-(HISTORY_LIMIT - 1)), { ...event }]
  }

  history(live: Settings, now: number): HistoryEvent[] {
    if (!this.refresh(live, now)) return []
    this.#history = this.#history.filter(({ at }) => at <= now && at + HISTORY_VALIDITY > now)

    return this.#history.map((event) => ({ ...event }))
  }
}

function scheduled(fire: Fire, now: number): boolean {
  return (
    fire.kind === 'scheduled' && Boolean(fire.id) && Number.isFinite(fire.slot) && fire.slot <= now
  )
}
