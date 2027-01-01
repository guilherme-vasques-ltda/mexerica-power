// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { eligibleBot, refuseStep, scopeOf } from './dispatch-deps'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'

export async function activeDeadline(doc: BergaRequestDoc, step: StoredStep) {
  if (!step.deadlineCheckId) throw refuseStep('Check the current deadline again.')
  const scope = scopeOf(doc)
  const { deadlineBrief } = await import('./deadline-brief')
  const authors = await Promise.all(
    doc.steps.map((item) => eligibleBot(scope, item.botId, doc.originSessionId)),
  )

  return deadlineBrief(scope, doc.steps, authors, step.deadlineCheckId)
}
