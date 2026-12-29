import { createHmac, timingSafeEqual } from 'node:crypto'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { redactSecrets } from '@/lib/secrets/scan'
import { entries } from '@/mexerica/notebooks/store'

import { applyDecision, renderDecision, sameDecision, subjectKey } from './decision'
import {
  decisionAccess,
  decisionAudience,
  decisionScope,
  saveDecision,
  snapshot,
  unavailableDecision,
} from './decision-store'
import { NOTE_LIMITS } from './notes'

import type { Decision, DecisionProposal } from './decision'
import type { DecisionActor } from './decision-store'
import type { ProjectDoc } from './schema'
import type { NotebookEntry } from '@/mexerica/notebooks/store'

const CLOCK = 5 * 60_000

function signature(
  actor: DecisionActor,
  project: ProjectDoc,
  before: NotebookEntry | null,
  proposal: DecisionProposal,
  next: Decision,
  expires: number,
) {
  const secret = config.auth.jwtSecret

  if (!secret) throw new AppError(503, 'unavailable', 'Decisions are temporarily unavailable')

  return createHmac('sha256', secret)
    .update('mexerica-project-decision-confirm-v1\0')
    .update(
      JSON.stringify([
        actor.teamId,
        actor.userId,
        project._id,
        project.revision,
        decisionAudience(project),
        before?._id ?? null,
        before?.version ?? 0,
        proposal,
        next,
        expires,
      ]),
    )
    .digest('base64url')
}

async function candidate(actor: DecisionActor, projectId: string, proposal: DecisionProposal) {
  const scope = decisionScope(actor.teamId, projectId)
  const subject = subjectKey(proposal.subject)

  if (!subject)
    throw new AppError(400, 'invalid_request', 'Enter a subject with letters or numbers')
  const before = await entries().findOne(
    {
      ...scope,
      ...(proposal.decisionId ? { _id: proposal.decisionId } : { decisionSubject: subject }),
    },
    {
      projection: {
        hybridVector: 0,
        ...(proposal.action === 'restore' ? {} : { decisionHistory: 0 }),
      },
    },
  )

  if (!before && proposal.decisionId) return unavailableDecision()
  if (before?.decision && before.decisionSubject !== subject)
    throw new AppError(400, 'invalid_request', 'A decision keeps its original subject')
  if (proposal.action === 'edit')
    return {
      before,
      ...applyDecision(proposal, before?.decision, before?.decision ? undefined : before?.text),
    }

  const saved = before?.decisionHistory?.find((entry) => entry.version === proposal.restoreVersion)

  if (!saved) return unavailableDecision()

  return {
    before,
    next: saved.decision ?? { subject: proposal.subject, conditions: [], legacyText: saved.text },
    omitted: [],
  }
}

function metric(
  event: 'unchanged' | 'confirmed' | 'conflict',
  fields: Record<string, string | number | boolean> = {},
) {
  logEvent('info', `mexerica.project_decisions.${event}`, fields)
}

export type DecisionPreview =
  | {
      status: 'unchanged' | 'saved'
      project: DecisionSource
      id: string
      current: ReturnType<typeof snapshot>
    }
  | {
      status: 'preview'
      project: DecisionSource
      id?: string
      before: ReturnType<typeof snapshot> | null
      next: Decision
      omitted: string[]
      reason: string
      receipt: string
    }
type DecisionSource = { id: string; name: string; audience: ReturnType<typeof decisionAudience> }

export async function prepareDecision(
  actor: DecisionActor,
  projectId: string,
  proposal: DecisionProposal,
  writes: () => boolean,
  receipt?: string,
): Promise<DecisionPreview> {
  if (!writes()) return unavailableDecision()
  await decisionAccess(actor, projectId, true)
  const { before, next, omitted } = await candidate(actor, projectId, proposal)
  const text = renderDecision(next)

  if (text.length > NOTE_LIMITS.decision)
    throw new AppError(
      400,
      'invalid_request',
      'The complete decision can have up to 500 characters',
    )
  const check = await redactSecrets([text, next.subject, proposal.reason].join('\n'))

  if (check.matches.length)
    throw new AppError(400, 'invalid_request', 'Remove credentials from the project decision')
  const { project } = await decisionAccess(actor, projectId, true)

  if (!writes()) return unavailableDecision()
  const source = { id: project._id, name: project.name, audience: decisionAudience(project) }

  if (before && sameDecision(before.decision, next)) {
    metric('unchanged')

    return {
      status: 'unchanged' as const,
      project: source,
      id: before._id,
      current: snapshot(before),
    }
  }

  if (receipt) {
    const [rawExpiry, mac] = receipt.split('.')
    const expiry = Number(rawExpiry)
    const expected = signature(actor, project, before, proposal, next, expiry)
    const supplied = Buffer.from(mac ?? '')

    if (!Number.isSafeInteger(expiry) || expiry < Date.now())
      throw new AppError(409, 'project_decision_preview_expired', 'Open the preview again')
    if (supplied.length === expected.length && timingSafeEqual(supplied, Buffer.from(expected))) {
      const saved = await saveDecision({
        actor,
        project,
        before,
        decision: next,
        reason: proposal.reason,
        text,
        writes,
        ...(proposal.action === 'restore' ? { restoreVersion: proposal.restoreVersion } : {}),
      })

      if (saved) {
        metric('confirmed', {
          omitted_preserved: omitted.length,
          restored: proposal.action === 'restore',
        })

        return {
          status: 'saved' as const,
          project: source,
          id: saved._id,
          current: snapshot(saved),
        }
      }
      const fresh = await prepareDecision(actor, projectId, proposal, writes)

      if (fresh.status === 'preview') metric('conflict')

      return fresh
    }
    metric('conflict')
  }
  const expires = Date.now() + CLOCK

  return {
    status: 'preview' as const,
    project: source,
    id: before?._id,
    before: before ? snapshot(before) : null,
    next,
    omitted,
    reason: proposal.reason,
    receipt: `${expires}.${signature(actor, project, before, proposal, next, expires)}`,
  }
}
