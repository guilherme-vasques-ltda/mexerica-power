import type { BergaRequest } from './contract.ts'
import type { BergaStep } from './step-types.ts'

export type RequestStep = { step: BergaStep; index: number }
type DeliveryState = 'attention' | 'review' | 'done' | 'incomplete' | 'working' | 'paused'

export type RequestDelivery = {
  key: string
  name?: string
  ordinal?: number
  current: RequestStep[]
  previous: RequestStep[]
  done: number
  state: DeliveryState
}

const delivered = (step: BergaStep) =>
  step.status === 'done' && !step.held && (!step.outcome || step.outcome.kind === 'done')

const review = (step: BergaStep) =>
  step.held ||
  ['ready', 'blocked', 'incomplete', 'handoff_needed'].includes(step.status) ||
  (step.outcome && step.outcome.kind !== 'done')

const active = (step: BergaStep) =>
  ['pending', 'starting', 'working', 'running', 'waiting'].includes(step.status)

export function requestStepPriority(steps: readonly RequestStep[]) {
  const waiting = steps.filter(({ step }) => step.status === 'attention')
  const reviews = steps.filter(({ step }) => step.status !== 'attention' && review(step))
  const result = steps.find(
    ({ step }) => delivered(step) && (step.outcome || step.summary || step.sessionId),
  )

  return { pending: [...waiting, ...reviews], result }
}

function stateOf(request: BergaRequest, current: RequestStep[], done: number): DeliveryState {
  if (done === current.length) return 'done'
  if (current.some(({ step }) => step.status === 'attention')) return 'attention'
  if (current.some(({ step }) => step.held || step.status === 'ready')) return 'review'
  if (current.some(({ step }) => review(step))) return 'incomplete'
  if (request.pause?.state === 'paused') return 'paused'
  if (request.canStop && current.some(({ step }) => active(step))) return 'working'

  return 'incomplete'
}

/** An id only groups steps within this request. Explicit parts can be revised in the same plan. */
export function requestDeliveries(request: BergaRequest): RequestDelivery[] {
  if (!request.steps.some((step) => step.delivery)) return []
  const groups = new Map<string, { name?: string; ordinal?: number; entries: RequestStep[] }>()
  let ordinal = 0

  request.steps.forEach((step, index) => {
    const delivery = step.delivery
    const key = delivery ? `delivery:${delivery.id}` : `step:${String(index)}`
    const current = groups.get(key)

    if (current) {
      current.name ??= delivery?.name
      current.entries.push({ step, index })
    } else {
      groups.set(key, {
        name: delivery ? delivery.name : step.title,
        ordinal: delivery ? ++ordinal : undefined,
        entries: [{ step, index }],
      })
    }
  })

  return [...groups].map(([key, { name, ordinal, entries }]) => {
    const parts = new Map<string, RequestStep>()
    const previous: RequestStep[] = []

    for (const entry of entries) {
      const { botId, delivery } = entry.step
      const part = delivery?.part ? JSON.stringify([botId, delivery.part]) : String(entry.index)
      const replaced = parts.get(part)

      if (replaced) previous.push(replaced)
      parts.set(part, entry)
    }
    const current = [...parts.values()]
    const done = current.filter(({ step }) => delivered(step)).length

    return { key, name, ordinal, current, previous, done, state: stateOf(request, current, done) }
  })
}
