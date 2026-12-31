import { config } from '@/config'
import { entries } from '@/mexerica/notebooks/store'
import { decisionAccess, currentDecision, decisionScope } from '@/mexerica/projects/decision-store'

import { mailErrors } from './errors'

import type { Decision, Deadline } from '@/mexerica/projects/decision'
import type { DecisionLink, FollowUp } from './follow-up-policy'
import type { MailScope } from './plugin'

export async function validateDecisionLink(scope: MailScope, link: DecisionLink) {
  if (!config.projectNotes) throw mailErrors.notFound()
  try {
    await decisionAccess(scope, link.projectId)
    const row = await currentDecision(scope, link.projectId, link.decisionId)

    if (!row || row.version !== link.version) throw mailErrors.notFound()
    await decisionAccess(scope, link.projectId)
  } catch {
    throw mailErrors.notFound()
  }

  return link
}

function deadline(choice: Decision | undefined) {
  return choice?.conditions.find((field) => field.kind === 'deadline')?.value
}

export function matchesDeadline(value: Deadline, dueAt: string, timeZone: string) {
  if (value.kind === 'instant') return Date.parse(value.instant) === Date.parse(dueAt)
  const parts = new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).formatToParts(new Date(dueAt))
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? ''

  return value.date === [part('year'), part('month'), part('day')].join('-')
}

export async function privateDecisionDeadline(
  scope: MailScope,
  item: FollowUp,
  state: FollowUp['state'] | 'scheduled' = item.state,
) {
  const link = item.decisionLink

  if (!config.projectNotes || item.mode === 'approval' || !link) return
  try {
    await decisionAccess(scope, link.projectId)
    const row = await currentDecision(scope, link.projectId, link.decisionId)

    if (!row) return
    const linkedDecision = { ...link, version: row.version }

    // An own reply can already be in Sent. Wait for the mail check before flagging its deadline.
    if (item.mode === 'mine' && state !== 'pending' && state !== 'review') {
      await decisionAccess(scope, link.projectId)

      return { linkedDecision }
    }
    const latest = deadline(row.decision)
    const baseline =
      !latest && row.version !== link.version
        ? await entries().findOne(
            {
              ...decisionScope(scope.teamId, link.projectId),
              _id: link.decisionId,
              version: row.version,
            },
            { projection: { decisionHistory: { $elemMatch: { version: link.version } } } },
          )
        : null
    const decisionNeedsReview = latest
      ? !matchesDeadline(latest, item.dueAt, item.timeZone)
      : Boolean(deadline(baseline?.decisionHistory?.[0]?.decision))

    await decisionAccess(scope, link.projectId)

    return {
      linkedDecision,
      ...(decisionNeedsReview ? { decisionNeedsReview: true as const } : {}),
    }
  } catch {
    return undefined
  }
}
