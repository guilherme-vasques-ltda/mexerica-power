// A report from a repeating step only closes its attempt: the checks decide the step.
import { stepField } from '../dispatch-deps'
import { methodReportFilter } from '../dispatch-method'
import { clip, isLive, LIMITS } from '../dispatch-store'
import { isCrashed, resumeCrashedStep } from '../run-crash'

import { attemptField, clipAttempt, endRepeat, moveRepeat } from './state'

import type { BergaRequestDoc, BergaStepStatus, StoredStep } from '../dispatch-store'
import type { StepOutcomeInput } from '../step-outcome'

type Closing = { id: string; status: BergaStepStatus; summary: string; at: Date }

export async function ingestRepeat(
  doc: BergaRequestDoc,
  step: StoredStep,
  report: Closing,
  mapped: { status: BergaStepStatus; outcome?: StepOutcomeInput },
) {
  const startedAt = step.repeat?.attempts.at(-1)?.startedAt

  if (!startedAt || report.at < startedAt) return false
  // The Task ran again after a crash; the next pass reads this report from the Task itself.
  if (isCrashed(step) && step.crashedAt && report.at > step.crashedAt)
    return resumeCrashedStep(doc, step)
  if (!isLive(step)) return false
  const { status, outcome } = mapped
  const stored = outcome ? { ...outcome, reportId: report.id, at: report.at } : undefined
  const set = {
    reportId: report.id,
    reportedAt: report.at,
    summary: clip(report.summary, LIMITS.summary),
    [attemptField(step, 'summary')]: clipAttempt(report.summary),
  }
  const where = {
    ...methodReportFilter(step, report.at),
    [stepField(step.index, 'reportId')]: { $ne: report.id },
    $or: [
      { [stepField(step.index, 'reportedAt')]: { $exists: false } },
      { [stepField(step.index, 'reportedAt')]: { $lte: report.at } },
    ],
  }

  if (status === 'waiting')
    return moveRepeat(doc, step, {
      set: { ...set, status, 'repeat.phase': 'working' },
      where: { ...where, parkedSlot: { $exists: false } },
    })
  if ((status === 'blocked' && outcome?.kind !== 'incomplete') || status === 'failed')
    return endRepeat(
      doc,
      step,
      'gave_up',
      { ...set, status, ...(stored ? { outcome: stored } : {}) },
      where,
    )

  return moveRepeat(doc, step, {
    set: {
      ...set,
      status: 'running',
      'repeat.phase': 'verifying',
      ...(stored?.kind === 'done' ? { 'repeat.outcome': stored } : {}),
    },
    unset: ['repeat.reading', 'repeat.misses', 'repeat.missedAt'],
    where,
  })
}
