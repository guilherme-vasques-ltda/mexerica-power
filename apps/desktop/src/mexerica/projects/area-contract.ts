// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Projects area (MEP-620): a person's own groups inside a project, and which task sits in
// which group. Mounted by the server under each project; only main turns these into paths.
import type { AgentsOperation } from '../../../shared/mexerica/project-agents.ts'
import type { HomeOperation } from '../../../shared/mexerica/project-home.ts'
import type { DeliverablesOperation } from '../projects-area/deliverables/contract.ts'
import type { WorkflowsOperation } from '../projects-area/workflows/contract.ts'
import type { ProjectHttpRequest } from './contract.ts'
import type { PrivateOperation } from './private-contract.ts'

export type AreaGroup = { id: string; name: string; order: number }
export type AreaPlacement = { ref: string; groupId: string }
export type ProjectArea = { groups: AreaGroup[]; placements: AreaPlacement[] }

export type AreaOperation =
  | { kind: 'area'; projectId: string }
  | { kind: 'createGroup'; projectId: string; name: string }
  | { kind: 'renameGroup'; projectId: string; groupId: string; name: string }
  | { kind: 'deleteGroup'; projectId: string; groupId: string }
  | { kind: 'placeTask'; projectId: string; ref: string; groupId: string | null }

/** Operations main routes outside `projectRequest`: sealed notes, the area, the project's Bot and
 *  rules, deliverables, workflows. */
export type RoutedElsewhere =
  | PrivateOperation
  | AreaOperation
  | HomeOperation
  | AgentsOperation
  | DeliverablesOperation
  | WorkflowsOperation

export const GROUP_NAME_MAX = 80

const UUID = /^[a-f0-9-]{36}$/u

/** `task:<sessionId>` for a task here, `capy:<connection>:<thread>` for a Capy conversation. */
export const TASK_REF = /^(?:task:[\w.:-]{1,128}|capy:[a-f0-9-]{36}:[A-Za-z0-9][\w-]{0,190})$/u

function uuid(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error('Invalid id')

  return value
}

export function groupName(value: unknown): string {
  // eslint-disable-next-line no-control-regex
  const name = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/gu, '').trim() : ''

  if (!name || name.length > GROUP_NAME_MAX) throw new Error('Invalid group name')

  return name
}

const AREA_KINDS = new Set(['area', 'createGroup', 'renameGroup', 'deleteGroup', 'placeTask'])

export const isAreaOperation = (op: { kind?: unknown } | null | undefined): op is AreaOperation =>
  typeof op?.kind === 'string' && AREA_KINDS.has(op.kind)

/** The route for an area operation; the renderer's value is checked, not trusted. */
export function areaRequest(teamId: string, op: AreaOperation): ProjectHttpRequest {
  if (typeof teamId !== 'string' || !/^[\w.:-]{1,128}$/u.test(teamId)) throw new Error('Invalid id')
  const area = `/teams/${encodeURIComponent(teamId)}/mexerica-projects/${uuid(op.projectId)}/area`

  switch (op.kind) {
    case 'area':
      return { method: 'GET', path: area }
    case 'createGroup':
      return { method: 'POST', path: `${area}/groups`, body: { name: groupName(op.name) } }
    case 'renameGroup':
      return {
        method: 'PATCH',
        path: `${area}/groups/${uuid(op.groupId)}`,
        body: { name: groupName(op.name) },
      }
    case 'deleteGroup':
      return { method: 'DELETE', path: `${area}/groups/${uuid(op.groupId)}` }
    case 'placeTask': {
      if (typeof op.ref !== 'string' || !TASK_REF.test(op.ref)) throw new Error('Invalid task')

      return {
        method: 'PUT',
        path: `${area}/placements`,
        body: { ref: op.ref, groupId: op.groupId === null ? null : uuid(op.groupId) },
      }
    }
  }
  throw new Error('Invalid project request')
}

/** The area as the server sent it; anything unexpected is dropped, never guessed. */
export function parseArea(value: unknown): ProjectArea {
  const raw = value as { groups?: unknown; placements?: unknown } | null
  const groups = (Array.isArray(raw?.groups) ? raw.groups : []).flatMap((item: unknown) => {
    const g = item as Partial<AreaGroup> | null

    return g &&
      typeof g.id === 'string' &&
      UUID.test(g.id) &&
      typeof g.name === 'string' &&
      g.name.length > 0 &&
      g.name.length <= GROUP_NAME_MAX
      ? [{ id: g.id, name: g.name, order: typeof g.order === 'number' ? g.order : 0 }]
      : []
  })
  const known = new Set(groups.map((group) => group.id))
  const placements = (Array.isArray(raw?.placements) ? raw.placements : []).flatMap(
    (item: unknown) => {
      const p = item as Partial<AreaPlacement> | null

      return p &&
        typeof p.ref === 'string' &&
        TASK_REF.test(p.ref) &&
        typeof p.groupId === 'string' &&
        known.has(p.groupId)
        ? [{ ref: p.ref, groupId: p.groupId }]
        : []
    },
  )

  return { groups: groups.toSorted((a, b) => a.order - b.order), placements }
}
