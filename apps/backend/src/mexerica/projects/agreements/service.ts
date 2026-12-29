import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { changed, forbidden, notFound } from '../deliverables/service'

import { deadline, exactInstant } from './deadline'

import type { Decision as PublishedDecision } from '../decision'
import type { ProjectDoc } from '../schema'
import type { DeliverableDoc } from '../deliverables/schema'
import type { DeliverableDeps } from '../deliverables/service'
import type { ProjectActor } from '../service'

export type DeadlineCheck = {
  id: string
  decisionVersion: number
  deliverableIds: [string, string]
  approvedRevisions?: [number, number]
  approvedBy: string
  approvedAt: Date
}

export type Decision = {
  version: number
  decision?: PublishedDecision
  deadlineCheck?: DeadlineCheck
}
export type DecisionStore = {
  access(actor: ProjectActor, projectId: string): Promise<{ project: ProjectDoc; canEdit: boolean }>
  read(teamId: string, projectId: string, id: string): Promise<Decision | null>
  save(
    teamId: string,
    projectId: string,
    id: string,
    version: number,
    expectedId: string | null,
    check: DeadlineCheck | null,
  ): Promise<boolean>
}
export type CheckDeps = DeliverableDeps & { decisions: DecisionStore }
type VersionRef = { id: string; revision: number }
export type CheckUpdate = {
  decisionVersion: number
  expectedId: string | null
  deliverables: [VersionRef, VersionRef] | null
}

const conflict = () =>
  new AppError(409, 'conflict', 'The decision or check changed; close and open it again')

async function decision(deps: CheckDeps, actor: ProjectActor, projectId: string, id: string) {
  const row = await deps.decisions.read(actor.teamId, projectId, id)

  if (!row) throw new AppError(404, 'not_found', 'Decision not found')

  return row
}

async function deliveries(
  deps: CheckDeps,
  actor: ProjectActor,
  projectId: string,
  ids: [string, string],
) {
  const load = async (id: string) => {
    const doc = await deps.store.get(actor.teamId, projectId, id)

    return doc && !doc.link ? doc : null
  }

  return Promise.all([load(ids[0]), load(ids[1])])
}

const pilotOwner = (actor: ProjectActor, scope: { project: ProjectDoc; canEdit: boolean }) =>
  actor.userId === scope.project.createdBy && scope.canEdit

export function approvedDeadline(row: Decision) {
  const field = row.decision?.conditions.find((item) => item.kind === 'deadline')

  if (field?.value.kind !== 'instant') return
  const instant = exactInstant(field.value.instant)

  if (instant === null) return

  return { instant, value: field.value.instant, timeZone: field.value.timeZone }
}

export async function saveDeadlineCheck(
  deps: CheckDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
  input: CheckUpdate,
) {
  const access = await deps.decisions.access(actor, projectId)

  if (!pilotOwner(actor, access)) throw forbidden()
  const row = await decision(deps, actor, projectId, id)

  if (row.version !== input.decisionVersion || (row.deadlineCheck?.id ?? null) !== input.expectedId)
    throw conflict()
  const [first, second] = input.deliverables ?? []
  let check: DeadlineCheck | null = null

  if (first && second) {
    if (!approvedDeadline(row) || first.id === second.id)
      throw new AppError(
        400,
        'validation_error',
        'Choose two deliverables and publish a deadline with a time and time zone',
      )
    const [a, b] = await deliveries(deps, actor, projectId, [first.id, second.id])

    if (!a || !b) throw notFound()
    if (a.revision !== first.revision || b.revision !== second.revision) throw changed()
    check = {
      id: randomUUID(),
      decisionVersion: row.version,
      deliverableIds: [first.id, second.id],
      approvedRevisions: [first.revision, second.revision],
      approvedBy: actor.userId,
      approvedAt: deps.now(),
    }
  }
  const current = await deps.decisions.access(actor, projectId)

  if (!pilotOwner(actor, current) || current.project.revision !== access.project.revision)
    throw conflict()
  if (
    !(await deps.decisions.save(actor.teamId, projectId, id, row.version, input.expectedId, check))
  )
    throw conflict()
}

function evidence(doc: DeliverableDoc | null, expected: number) {
  if (!doc) return null
  const found = deadline(doc.content)

  return {
    id: doc._id,
    title: doc.title,
    revision: doc.revision,
    value: found?.value,
    line: found?.line,
    status: !found
      ? ('unverified' as const)
      : found.instant === expected
        ? ('verified' as const)
        : ('divergent' as const),
  }
}

export async function readDeadlineCheck(
  deps: CheckDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
  onlyOwner = false,
) {
  const access = await deps.decisions.access(actor, projectId)

  if (onlyOwner && !pilotOwner(actor, access)) throw forbidden()
  const row = await decision(deps, actor, projectId, id)
  const check = row.deadlineCheck
  const canManage = pilotOwner(actor, access)
  const expected = check?.decisionVersion === row.version ? approvedDeadline(row) : undefined
  const base = { version: row.version, canManage, checkId: check?.id ?? null }

  if (!check || !expected) return { ...base, status: check ? 'changed' : 'off' }
  const docs = await deliveries(deps, actor, projectId, check.deliverableIds)
  const latest = await deliveries(deps, actor, projectId, check.deliverableIds)
  const current = await decision(deps, actor, projectId, id)
  const stillVisible = await deps.decisions.access(actor, projectId)

  if (
    stillVisible.project.revision !== access.project.revision ||
    pilotOwner(actor, stillVisible) !== canManage ||
    current.version !== row.version ||
    current.deadlineCheck?.id !== check.id
  )
    throw conflict()
  if (docs.some((doc, i) => doc?.revision !== latest[i]?.revision)) throw changed()
  const items = latest.map((doc) => evidence(doc, expected.instant))

  return {
    ...base,
    status: items.some((item) => item?.status === 'divergent')
      ? 'divergent'
      : items.every((item) => item?.status === 'verified')
        ? 'verified'
        : 'unverified',
    expected: expected.value,
    expectedTimeZone: expected.timeZone,
    items,
    checkedAt: deps.now(),
    approvedRevisions: check.approvedRevisions,
    approvedAt: check.approvedAt,
    approvedBy: check.approvedBy,
    projectName: stillVisible.project.name,
    audience: stillVisible.project.visibility,
  }
}
