import type { Clock } from './clock'

type Step = 'reply' | 'sent' | 'bot'

/** The half and the longest of one step, in ms. */
export type StepTimes = { half: number; longest: number; count: number }

/**
 * How long the person waited in a call, for its line in the log: from their last word to the voice
 * (`reply`), from it to the Bot having the request (`sent`), and from that to its answer (`bot`).
 * Numbers alone, never a word.
 */
export class CallTimings {
  private readonly steps: Partial<Record<Step, number[]>> = {}
  /** The last word nobody answered yet. */
  private unanswered: number | undefined
  private lastWord: number | undefined

  constructor(private readonly clock: Clock) {}

  /** The person's last word so far, by when its audio reached the server. */
  heard(at: number) {
    this.unanswered = at
    this.lastWord = at
  }

  spoke() {
    if (this.unanswered !== undefined) this.add('reply', this.unanswered)
    this.unanswered = undefined
  }

  /** The Bot has a request; the returned one is called with its answer. */
  sent() {
    const at = this.clock.now()

    if (this.lastWord !== undefined) this.add('sent', this.lastWord)

    return () => this.add('bot', at)
  }

  /** `car` tells the calls from the car apart. */
  summary(car?: true): { waits: Partial<Record<Step, StepTimes>>; car?: true } {
    const waits: Partial<Record<Step, StepTimes>> = {}

    for (const [step, all] of Object.entries(this.steps) as [Step, number[]][]) {
      const sorted = all.toSorted((a, b) => a - b)

      waits[step] = {
        half: sorted[Math.floor((sorted.length - 1) / 2)] ?? 0,
        longest: sorted.at(-1) ?? 0,
        count: sorted.length,
      }
    }

    return { waits, ...(car && { car }) }
  }

  private add(step: Step, from: number) {
    const waited = Math.max(0, Math.round(this.clock.now() - from))

    this.steps[step] = [...(this.steps[step] ?? []), waited]
  }
}
