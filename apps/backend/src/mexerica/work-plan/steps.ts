import { citations, proves, subjectsOf } from './proof'

import type { StepCheck, Subject } from './proof'
import type { PlanEntry } from '@/lib/claude-code-preview/plan-update'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

type ToolUpdate = Extract<PreviewAgentUpdate, { kind: 'tool' }>
type Step = { key: string; entry: PlanEntry }
type Proof = { subject: Subject; check: StepCheck }
type Action = { keys: string[]; subjects: Subject[]; exitedWell: boolean; background: boolean }

/**
 * A step of the agent's checklist with the first call it made while on it, for a reader to open,
 * and `checked` when the app saw everything the step names happen while the step was in progress.
 */
export type WorkStep = PlanEntry & { callId?: string; checked?: StepCheck }

const same = (a: Subject, b: Subject) => a.kind === b.kind && a.value === b.value

/** The newest proof of a step that names something and has all of it proven. */
function checkOf(entry: PlanEntry, proofs: readonly Proof[]): StepCheck | undefined {
  if (entry.status !== 'completed') return undefined
  const named = citations(entry.content)
  const found = named.map((one) => proofs.findLast(({ subject }) => proves(subject, one)))

  return found.every((proof) => proof !== undefined)
    ? found.map(({ check }) => check).toSorted((a, b) => b.at - a.at)[0]
    : undefined
}

/**
 * Follows a turn's checklist beside the calls the agent makes. A step keeps what was seen of it
 * by its own words, so a list written again carries it over and a reworded step starts anew;
 * two steps with the same words are told apart by their order. What the agent says of a step is
 * never proof: only the result the runtime reported for a call is.
 */
export function createWorkSteps(now: () => number = Date.now) {
  const calls = new Map<string, string>()
  const proofs = new Map<string, Proof[]>()
  const actions = new Map<string, Action>()
  let steps: Step[] = []

  const inProgress = () =>
    steps.flatMap(({ key, entry }) => (entry.status === 'in_progress' ? [key] : []))

  const list = (): WorkStep[] =>
    steps.map(({ key, entry }) => {
      const callId = calls.get(key)
      const checked = checkOf(entry, proofs.get(key) ?? [])

      return { ...entry, ...(callId ? { callId } : {}), ...(checked ? { checked } : {}) }
    })

  /** Records a call's result for the steps it began and ended in; a failure takes back what it had proven. */
  function settle(callId: string, action: Action, completed: boolean) {
    const current = new Set(inProgress())

    for (const key of action.keys.filter((one) => current.has(one)))
      for (const subject of action.subjects) {
        const kept = (proofs.get(key) ?? []).filter((proof) => !same(proof.subject, subject))
        const good =
          completed && !action.background && (subject.kind === 'file' || action.exitedWell)

        proofs.set(
          key,
          good ? [...kept, { subject, check: { kind: subject.kind, callId, at: now() } }] : kept,
        )
      }
  }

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
      const started = inProgress().filter((key) => !calls.has(key))

      for (const key of started) calls.set(key, toolCallId)

      return started.length > 0
    },
    /** Each update of a call the agent itself made, with the input known for it so far. */
    result(update: ToolUpdate, input: unknown): void {
      const { toolCallId: id, status, acpCall } = update
      const action = actions.get(id) ?? {
        keys: inProgress(),
        subjects: [],
        exitedWell: false,
        background: false,
      }

      actions.set(id, action)
      for (const subject of subjectsOf(update, input))
        if (!action.subjects.some((one) => same(one, subject))) action.subjects.push(subject)
      if (acpCall?.bashTerminal?.succeeded) action.exitedWell = true
      if (acpCall?.bashTerminal?.background) action.background = true
      if (!['completed', 'failed', 'cancelled'].includes(status)) return
      settle(id, action, status === 'completed' && !acpCall?.didNotRun)
    },
  }
}
