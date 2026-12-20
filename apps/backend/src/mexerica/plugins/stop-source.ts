// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { conflict } from './contract'

import type { RecordPlan, Scope } from './contract'
import type { Services } from './service'

export async function holdStopSource(
  store: Services['store'],
  scope: Scope,
  { source }: RecordPlan,
  now: number,
) {
  if (!source) throw conflict()
  const parent = await store.find(scope, source.planId)
  const step = parent.steps[source.index]

  if (
    parent.state !== 'active' ||
    (parent.busyUntil ?? 0) > now ||
    !step?.remote ||
    step.remote.id !== source.remote.id ||
    step.remote.runId !== source.remote.runId ||
    !['running', 'waiting'].includes(step.status)
  )
    throw conflict()
  if (step.stopRequested) return
  const steps = parent.steps.map((s, i) => (i === source.index ? { ...s, stopRequested: true } : s))

  await store.save(scope, { ...parent, steps }, now)
}
