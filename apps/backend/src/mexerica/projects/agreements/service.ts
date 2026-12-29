import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { changed, forbidden, notFound, seen } from '../deliverables/service'

import { deadline } from './deadline'

import type { DeliverableDoc } from '../deliverables/schema'
import type { DeliverableDeps } from '../deliverables/service'
import type { ProjectActor } from '../service'

export type DeadlineCheck = {
  id: string
  decisionVersion: number
  deliverableIds: [string, string]
  approvedBy: string
  approvedAt: Date
}

export type Decision = { version: number; text: string; deadlineCheck?: DeadlineCheck }
export type DecisionStore = {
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

const pilotOwner = (actor: ProjectActor, createdBy: string) =>
  actor.userId === createdBy && actor.role !== 'VIEWER'

export async function saveDeadlineCheck(
  deps: CheckDeps,
  actor: ProjectActor,
  projectId: string,
  id: string,
  input: CheckUpdate,
) {
  const project = await seen(deps, actor, projectId)

  if (!pilotOwner(actor, project.createdBy)) throw forbidden()
  const row = await decision(deps, actor, projectId, id)

  if (row.version !== input.decisionVersion || (row.deadlineCheck?.id ?? null) !== input.expectedId)
    throw conflict()
  const [first, second] = input.deliverables ?? []
  let check: DeadlineCheck | null = null

  if (first && second) {
    if (!deadline(row.text) || first.id === second.id)
      throw new AppError(400, 'validation_error', 'Choose two deliveries and save a dated deadline')
    const [a, b] = await deliveries(deps, actor, projectId, [first.id, second.id])

    if (!a || !b) throw notFound()
    if (a.revision !== first.revision || b.revision !== second.revision) throw changed()
    check = {
      id: randomUUID(),
      decisionVersion: row.version,
      deliverableIds: [first.id, second.id],
      approvedBy: actor.userId,
      approvedAt: deps.now(),
    }
  }
  const current = await seen(deps, actor, projectId)

  if (!pilotOwner(actor, current.createdBy) || current.revision !== project.revision)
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
  const project = await seen(deps, actor, projectId)

  if (onlyOwner && !pilotOwner(actor, project.createdBy)) throw forbidden()
  const row = await decision(deps, actor, projectId, id)
  const check = row.deadlineCheck
  const canManage = pilotOwner(actor, project.createdBy)
  const expected = check?.decisionVersion === row.version ? deadline(row.text) : undefined
  const base = { version: row.version, canManage, checkId: check?.id ?? null }

  if (!check || !expected) return { ...base, status: check ? 'changed' : 'off' }
  const docs = await deliveries(deps, actor, projectId, check.deliverableIds)
  const latest = await deliveries(deps, actor, projectId, check.deliverableIds)
  const current = await decision(deps, actor, projectId, id)
  const stillVisible = await seen(deps, actor, projectId)

  if (
    stillVisible.revision !== project.revision ||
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
    items,
    checkedAt: deps.now(),
    approvedAt: check.approvedAt,
    approvedBy: check.approvedBy,
    projectName: project.name,
    audience: project.visibility,
  }
}
