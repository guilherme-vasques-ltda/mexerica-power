// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'

import { stepField } from './dispatch-deps'
import { methodReportFilter } from './dispatch-method'
import { bergaRequests, clip, isTerminal, LIMITS } from './dispatch-store'
import { outcomeStatus, readStepOutcome } from './step-outcome'
import { ingestRepeat } from './until/report'

import type { BergaRequestDoc, BergaStepStatus, StoredStep } from './dispatch-store'

type Report = {
  id: string
  status: BergaStepStatus
  summary: string
  at: Date
  data?: Record<string, unknown>
}

const MISSING_OUTCOME_REASON = 'The step reported done without a valid outcome; it awaits review.'

function mappedReport(report: Report) {
  const parsed = readStepOutcome(report.data, report.summary)

  if (report.status === 'done') {
    if (!parsed)
      return {
        status: 'ready' as BergaStepStatus,
        reason: MISSING_OUTCOME_REASON,
        reasonCode: 'missing_outcome' as const,
      }

    return { status: outcomeStatus(parsed.kind), outcome: parsed }
  }
  if (report.status === 'blocked' && parsed && parsed.kind !== 'done')
    return { status: 'blocked' as BergaStepStatus, outcome: parsed }

  return { status: report.status }
}

async function ingestReportLegacy(doc: BergaRequestDoc, step: StoredStep, report: Report) {
  const field = (name: string) => stepField(step.index, name)
  const at = new Date()
  const result = await bergaRequests().updateOne(
    {
      _id: doc._id,
      [field('sessionId')]: step.sessionId,
      ...methodReportFilter(step, report.at),
      ...(report.status === 'waiting' ? { parkedSlot: { $exists: false } } : {}),
      [field('status')]: { $nin: ['pending', 'stopped', 'skipped'] },
      [field('reportId')]: { $ne: report.id },
      $or: [
        { [field('reportedAt')]: { $exists: false } },
        { [field('reportedAt')]: { $lte: report.at } },
      ],
    },
    {
      $set: {
        [field('status')]: report.status,
        [field('summary')]: clip(report.summary, LIMITS.summary),
        [field('reportId')]: report.id,
        [field('reportedAt')]: report.at,
        ...(isTerminal(report.status) ? { [field('finishedAt')]: at } : {}),
        updatedAt: at,
      },
      $unset: { [field('reason')]: '', [field('reasonCode')]: '' },
    },
  )

  return result.modifiedCount > 0
}

/** A report changes its step once, and an older one never replaces a newer one; after an outcome, a different report is held for review. */
export async function ingestReport(doc: BergaRequestDoc, step: StoredStep, report: Report) {
  if (step.methodWait || (step.methodResumeAt && report.at < step.methodResumeAt)) return false
  if (step.repeat) return ingestRepeat(doc, step, report, mappedReport(report))
  if (!config.mexericaBergaOutcomes) return ingestReportLegacy(doc, step, report)
  const field = (name: string) => stepField(step.index, name)
  const at = new Date()
  const mapped = mappedReport(report)
  const refused = isTerminal(mapped.status)
    ? ['pending', 'stopped', 'skipped', 'failed']
    : ['pending', 'stopped', 'skipped']
  const set: Record<string, unknown> = {
    [field('status')]: mapped.status,
    [field('summary')]: clip(report.summary, LIMITS.summary),
    [field('reportId')]: report.id,
    [field('reportedAt')]: report.at,
    ...(isTerminal(mapped.status) ? { [field('finishedAt')]: at } : {}),
    updatedAt: at,
  }
  const unset: Record<string, ''> = {}

  if ('outcome' in mapped && mapped.outcome)
    set[field('outcome')] = {
      kind: mapped.outcome.kind,
      summary: mapped.outcome.summary,
      evidence: mapped.outcome.evidence,
      remaining: mapped.outcome.remaining,
      reportId: report.id,
      at: report.at,
    }
  if ('reason' in mapped && mapped.reason) set[field('reason')] = mapped.reason
  else unset[field('reason')] = ''
  if ('reasonCode' in mapped && mapped.reasonCode) set[field('reasonCode')] = mapped.reasonCode
  else unset[field('reasonCode')] = ''

  const result = await bergaRequests().updateOne(
    {
      _id: doc._id,
      [field('sessionId')]: step.sessionId,
      ...methodReportFilter(step, report.at),
      ...(report.status === 'waiting' ? { parkedSlot: { $exists: false } } : {}),
      [field('status')]: { $nin: refused },
      [field('reportId')]: { $ne: report.id },
      [field('outcome')]: { $exists: false },
      $or: [
        { [field('reportedAt')]: { $exists: false } },
        { [field('reportedAt')]: { $lte: report.at } },
      ],
    },
    {
      $set: set,
      ...(Object.keys(unset).length ? { $unset: unset } : {}),
    },
  )

  if (result.modifiedCount > 0) return true
  const parsed = readStepOutcome(report.data, report.summary)

  await bergaRequests().updateOne(
    {
      _id: doc._id,
      [field('sessionId')]: step.sessionId,
      ...methodReportFilter(step, report.at),
      [field('status')]: { $nin: ['pending', 'stopped', 'skipped'] },
      [field('reportId')]: { $ne: report.id },
      [field('outcome')]: { $exists: true },
      $or: [
        { [field('heldReport.at')]: { $exists: false } },
        { [field('heldReport.at')]: { $lte: report.at } },
      ],
    },
    {
      $set: {
        [field('heldReport')]: {
          status: report.status,
          ...(parsed ? { kind: parsed.kind } : {}),
          summary: clip(report.summary, LIMITS.summary),
          reportId: report.id,
          at: report.at,
        },
      },
    },
  )

  return false
}
