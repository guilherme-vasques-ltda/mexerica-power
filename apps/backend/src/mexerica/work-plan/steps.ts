import type { PlanEntry } from '@/lib/claude-code-preview/plan-update'

/** A step of the agent's checklist with the first call it made while on it, for a reader to open. */
export type WorkStep = PlanEntry & { callId?: string }

/**
 * Follows a turn's checklist beside the calls the agent makes. A step keeps what was seen of it
 * by its own words, so a list written again carries it over and a reworded step starts anew;
 * two steps with the same words are told apart by their order.
 */
export function createWorkSteps() {
  const calls = new Map<string, string>()
  let steps: { key: string; entry: PlanEntry }[] = []

  const list = (): WorkStep[] =>
    steps.map(({ key, entry }) => {
      const callId = calls.get(key)

      return { ...entry, ...(callId ? { callId } : {}) }
    })

  return {
    list,
    report(entries: readonly PlanEntry[]): WorkStep[] {
      const seen = new Map<string, number>()

      steps = entries.map((entry) => {
        const nth = seen.get(entry.content) ?? 0

        seen.set(entry.content, nth + 1)

        return { key: `${String(nth)}:${entry.content}`, entry }
      })

      return list()
    },
    /** A call the agent itself made. True when it is the first of a step in progress. */
    call(toolCallId: string): boolean {
      const started = steps.filter(
        ({ key, entry }) => entry.status === 'in_progress' && !calls.has(key),
      )

      for (const { key } of started) calls.set(key, toolCallId)

      return started.length > 0
    },
  }
}
