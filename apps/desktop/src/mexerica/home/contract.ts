import { PERMISSION_KINDS } from '../trigger-editor/automationAction.ts'
import { MAX_SECTIONS, MAX_SECTION_NAME, MAX_SESSION_ID } from './sections.ts'

import type { HeldDecision } from '../held-messages/contract.ts'
import type { AutomationAction } from '../trigger-editor/automationAction.ts'
import type { NewCheck } from '../one-time-checks/contract.ts'
import type { BotSection } from './sections.ts'

// The apps' home, mounted by the server at /teams/:teamId/mexerica-home. The renderer names an
// operation; only main turns it into a path (`homeRequest`), so no free path crosses IPC.

export type HomeOperation =
  | { kind: 'capabilities' }
  | { kind: 'sections' }
  | { kind: 'saveSections'; expectedRevision: number; sections: BotSection[] }
  | { kind: 'statusSummary' }
  | { kind: 'loops' }
  | { kind: 'reminders' }
  | { kind: 'pauseLoop' | 'resumeLoop' | 'removeLoop'; loopId: string }
  | { kind: 'heldMessages' }
  | { kind: 'decideHeldMessage'; heldId: string; decision: HeldDecision }
  | { kind: 'checks' }
  | { kind: 'createCheck'; check: NewCheck }
  | { kind: 'approveCheck' | 'cancelCheck'; checkId: string }
  | { kind: 'gateReadsStatus'; triggerId: string }
  | { kind: 'savingsTrial'; triggerId: string }
  | { kind: 'startSavingsTrial'; triggerId: string; taskId: string; consent: true }
  | { kind: 'discardSavingsTrial'; triggerId: string; id: string }
  | { kind: 'automationPermissions'; triggerId: string }
  | {
      kind: 'allowAutomationAction'
      triggerId: string
      /** `basis`, from a rehearsal's card: what was rehearsed. */
      action: AutomationAction & { basis?: string }
      /** The Bot runs here: main looks the folder up and sends where it really is. */
      onThisComputer?: boolean
    }
  | { kind: 'removeAutomationPermission'; triggerId: string; permissionId: string }
  | { kind: 'rehearseAutomation'; triggerId: string; requestId: string }
  | { kind: 'gateReadsTest'; triggerId: string; scheduledGate: unknown }

export type HomeResponse =
  { ok: true; value: unknown } | { ok: false; status: number; message: string }

export type HomeHttpRequest = {
  method: 'GET' | 'PUT' | 'POST' | 'DELETE'
  path: string
  body?: unknown
}

const SEGMENT = /^[\w.:-]{1,128}$/u
const SECTION_ID = /^[\w-]{1,64}$/u
const LOOP_ID = /^[a-f\d]{24}$/u
const GUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/iu

function loopPath(base: string, loopId: unknown): string {
  if (typeof loopId !== 'string' || !LOOP_ID.test(loopId)) throw new Error('Invalid loop')

  return `${base}/loops/${loopId}`
}

/** One of the four decisions, with its text when it has one; the server checks its length. */
function checkedDecision(value: unknown): HeldDecision {
  const { action, text } = (value ?? {}) as { action?: unknown; text?: unknown }

  if (action === 'run' || action === 'read') return { action }
  if ((action === 'edit' || action === 'reply') && typeof text === 'string') return { action, text }
  throw new Error('Invalid decision')
}

function checkPath(base: string, checkId: unknown): string {
  if (typeof checkId !== 'string' || !LOOP_ID.test(checkId)) throw new Error('Invalid check')

  return `${base}/scheduled-checks/${checkId}`
}

/** A new check: only its known fields cross; the server checks every one of them again. */
function checkedNewCheck(value: unknown): NewCheck {
  const draft = value as Partial<NewCheck> | null
  const text = (field: unknown, max: number): field is string =>
    typeof field === 'string' && field.length > 0 && field.length <= max

  if (
    !draft ||
    !text(draft.sessionId, MAX_SESSION_ID) ||
    !text(draft.label, 120) ||
    !text(draft.dueAt, 40) ||
    draft.ownerConsent !== true ||
    !text(draft.check?.url, 2048)
  )
    throw new Error('Invalid check')
  const { url, expectBodyContains } = draft.check

  if (expectBodyContains !== undefined && !text(expectBodyContains, 512))
    throw new Error('Invalid check')

  return {
    sessionId: draft.sessionId,
    label: draft.label,
    dueAt: draft.dueAt,
    check: { kind: 'http', url, ...(expectBodyContains ? { expectBodyContains } : {}) },
    ownerConsent: true,
  }
}

function gatePath(base: string, triggerId: unknown): string {
  if (typeof triggerId !== 'string' || !LOOP_ID.test(triggerId)) throw new Error('Invalid trigger')

  return `${base}/trigger-gate-reads/${triggerId}`
}

function permissionsPath(base: string, triggerId: unknown, permissionId?: unknown): string {
  const ids = permissionId === undefined ? [triggerId] : [triggerId, permissionId]

  if (!ids.every((id) => typeof id === 'string' && LOOP_ID.test(id)))
    throw new Error('Invalid permission')

  return `${base}/automation-permissions/${ids.join('/')}`
}

function checkedRequestId(value: unknown): string {
  if (typeof value !== 'string' || !SECTION_ID.test(value)) throw new Error('Invalid request')

  return value
}

function checkedAction(value: unknown): AutomationAction & { basis?: string } {
  const { kind, target, basis } = (value ?? {}) as Partial<AutomationAction & { basis: string }>

  if (
    !kind ||
    !PERMISSION_KINDS.includes(kind) ||
    typeof target !== 'string' ||
    !target ||
    target.length > 4096 ||
    (basis !== undefined && !(typeof basis === 'string' && /^[a-f\d]{64}$/u.test(basis)))
  )
    throw new Error('Invalid permission')

  return { kind, target, ...(basis === undefined ? {} : { basis }) }
}

/** A draft of the reads gate: a small object with a few steps; the server checks every field. */
function checkedGateDraft(value: unknown): Record<string, unknown> {
  const draft = value as { steps?: unknown } | null

  if (
    !draft ||
    typeof draft !== 'object' ||
    Array.isArray(draft) ||
    !Array.isArray(draft.steps) ||
    draft.steps.length === 0 ||
    draft.steps.length > 4 ||
    JSON.stringify(draft).length > 4096
  )
    throw new Error('Invalid check')

  return draft
}

function checkedSections(value: unknown): BotSection[] {
  if (!Array.isArray(value) || value.length > MAX_SECTIONS) throw new Error('Invalid sections')

  return value.map((entry: unknown) => {
    const section = entry as Partial<BotSection> | null

    if (
      !section ||
      typeof section.id !== 'string' ||
      !SECTION_ID.test(section.id) ||
      typeof section.name !== 'string' ||
      section.name.length === 0 ||
      section.name.length > MAX_SECTION_NAME ||
      typeof section.collapsed !== 'boolean' ||
      !Array.isArray(section.sessionIds) ||
      section.sessionIds.length > 500 ||
      section.sessionIds.some(
        (id) => typeof id !== 'string' || id.length === 0 || id.length > MAX_SESSION_ID,
      )
    )
      throw new Error('Invalid sections')

    return {
      id: section.id,
      name: section.name,
      collapsed: section.collapsed,
      sessionIds: section.sessionIds,
    }
  })
}

/** Main's only way from an operation to an authenticated route; anything else throws. */
export function homeRequest(teamId: string, op: HomeOperation): HomeHttpRequest {
  if (typeof teamId !== 'string' || !SEGMENT.test(teamId)) throw new Error('Invalid id')
  const base = `/teams/${encodeURIComponent(teamId)}/mexerica-home`
  // The renderer's value crosses IPC: it is checked, not trusted to match the type.
  const unchecked = op as HomeOperation | null | undefined

  if (!unchecked) throw new Error('Invalid home request')
  switch (unchecked.kind) {
    case 'capabilities':
      return { method: 'GET', path: `${base}/capabilities` }
    case 'sections':
      return { method: 'GET', path: `${base}/sections` }
    case 'saveSections': {
      const { expectedRevision } = unchecked

      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
        throw new Error('Invalid revision')

      return {
        method: 'PUT',
        path: `${base}/sections`,
        body: { expectedRevision, sections: checkedSections(unchecked.sections) },
      }
    }
    case 'statusSummary':
      return { method: 'GET', path: `${base}/status-summary` }
    case 'loops':
      return { method: 'GET', path: `${base}/loops` }
    // The person's own reminders still to come, from the existing owner-only reminders route.
    case 'reminders':
      return {
        method: 'GET',
        path: `/teams/${encodeURIComponent(teamId)}/agent-reminders?status=pending`,
      }
    case 'pauseLoop':
      return { method: 'POST', path: `${loopPath(base, unchecked.loopId)}/pause` }
    case 'resumeLoop':
      return { method: 'POST', path: `${loopPath(base, unchecked.loopId)}/resume` }
    case 'removeLoop':
      return { method: 'DELETE', path: loopPath(base, unchecked.loopId) }
    case 'heldMessages':
      return { method: 'GET', path: `${base}/held-messages` }
    case 'decideHeldMessage': {
      const { heldId } = unchecked

      if (typeof heldId !== 'string' || !LOOP_ID.test(heldId)) throw new Error('Invalid message')

      return {
        method: 'POST',
        path: `${base}/held-messages/${heldId}/decision`,
        body: checkedDecision(unchecked.decision),
      }
    }
    case 'checks':
      return { method: 'GET', path: `${base}/scheduled-checks` }
    case 'createCheck':
      return {
        method: 'POST',
        path: `${base}/scheduled-checks`,
        body: checkedNewCheck(unchecked.check),
      }
    case 'approveCheck':
      return { method: 'POST', path: `${checkPath(base, unchecked.checkId)}/approve` }
    case 'cancelCheck':
      return { method: 'DELETE', path: checkPath(base, unchecked.checkId) }
    case 'gateReadsStatus':
      return { method: 'GET', path: gatePath(base, unchecked.triggerId) }
    case 'savingsTrial':
      return { method: 'GET', path: `${gatePath(base, unchecked.triggerId)}/trial` }
    case 'startSavingsTrial':
      if (typeof unchecked.taskId !== 'string' || !GUID.test(unchecked.taskId) || !unchecked.consent)
        throw new Error('Invalid task trial')

      return {
        method: 'POST',
        path: `${gatePath(base, unchecked.triggerId)}/trial`,
        body: { taskId: unchecked.taskId, consent: true },
      }
    case 'discardSavingsTrial':
      if (typeof unchecked.id !== 'string' || !GUID.test(unchecked.id))
        throw new Error('Invalid trial')

      return {
        method: 'DELETE',
        path: `${gatePath(base, unchecked.triggerId)}/trial`,
        body: { id: unchecked.id },
      }
    case 'automationPermissions':
      return { method: 'GET', path: permissionsPath(base, unchecked.triggerId) }
    case 'allowAutomationAction':
      return {
        method: 'POST',
        path: permissionsPath(base, unchecked.triggerId),
        body: checkedAction(unchecked.action),
      }
    case 'removeAutomationPermission':
      return {
        method: 'DELETE',
        path: permissionsPath(base, unchecked.triggerId, unchecked.permissionId ?? null),
      }
    case 'rehearseAutomation':
      return {
        method: 'POST',
        path: `${permissionsPath(base, unchecked.triggerId)}/rehearse`,
        body: { requestId: checkedRequestId(unchecked.requestId) },
      }
    case 'gateReadsTest':
      return {
        method: 'POST',
        path: `${gatePath(base, unchecked.triggerId)}/test`,
        body: { scheduledGate: checkedGateDraft(unchecked.scheduledGate) },
      }
    default:
      throw new Error('Invalid home request')
  }
}
