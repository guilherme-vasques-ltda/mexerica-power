// Project deliverables (MEP-1296) as the server sends them: specs, plans, tasks, reviews,
// walkthroughs and files a person or a Bot leaves inside a project. Unknown fields are ignored.
import { commentRequest } from './commentContract.ts'
import {
  CORRECTION_OPERATION_KINDS,
  correctionRequest,
  isCorrectionOperation,
} from './correctionContract.ts'
import { DECISION_OPERATION_KINDS, decisionRequest } from './decisionContract.ts'
import { DELIVERABLE_LIMITS, isFolder, isWebLink } from './contractValues.ts'
import { HISTORY_OPERATION_KINDS, historyRequest, isHistoryOperation } from './historyContract.ts'
import {
  SHORTCUT_OPERATION_KINDS,
  isShortcutOperation,
  shortcutRequest,
} from './shortcutContract.ts'

import type { DeliverableCommentsOperation } from './commentContract.ts'
import type { DeliverableCorrectionOperation } from './correctionContract.ts'
import type { DecisionOperation } from './decisionContract.ts'
import type { DeliverableHistoryOperation } from './historyContract.ts'
import type { DeliverableShortcutOperation } from './shortcutContract.ts'

export { DELIVERABLE_LIMITS, isFolder, isWebLink } from './contractValues.ts'

export const DELIVERABLE_KINDS = ['spec', 'plan', 'task', 'review', 'walkthrough', 'file'] as const
export const DELIVERABLE_STATUSES = ['todo', 'in_progress', 'done'] as const

export type DeliverableKind = (typeof DELIVERABLE_KINDS)[number]
export type DeliverableStatus = (typeof DELIVERABLE_STATUSES)[number]

export type DeliverableSource = {
  by: 'person' | 'bot'
  userId: string
  botId?: string
  sessionId?: string
}

export type DeliverableSummary = {
  id: string
  projectId: string
  folder: string
  kind: DeliverableKind
  title: string
  status: DeliverableStatus
  link: string | null
  source: DeliverableSource
  revision: number
  createdAt: string
  updatedAt: string
  /** When the title, text or link last changed; an older server does not say. */
  textChangedAt?: string
  canManage: boolean
}

export type Deliverable = DeliverableSummary & { content: string }

export type DeliverableFilter = {
  kind?: DeliverableKind
  status?: DeliverableStatus
  folder?: string
}
export type DeliverableDraft = {
  kind: DeliverableKind
  title: string
  folder?: string
  status?: DeliverableStatus
  content?: string
  link?: string | null
}
export type DeliverableChanges = Partial<DeliverableDraft>

export type { CommentStatus, DeliverableCommentsOperation } from './commentContract.ts'
export { COMMENT_LIMITS } from './commentContract.ts'

export type DeliverablesOperation =
  | DeliverableCommentsOperation
  | DeliverableHistoryOperation
  | DecisionOperation
  | DeliverableShortcutOperation
  | DeliverableCorrectionOperation
  | { kind: 'deliverables'; projectId: string; filter?: DeliverableFilter }
  | { kind: 'deliverable'; projectId: string; deliverableId: string }
  | { kind: 'createDeliverable'; projectId: string; draft: DeliverableDraft }
  | {
      kind: 'updateDeliverable'
      projectId: string
      deliverableId: string
      expectedRevision: number
      changes: DeliverableChanges
    }
  | {
      kind: 'removeDeliverable'
      projectId: string
      deliverableId: string
      expectedRevision: number
    }

const OPERATION_KINDS = new Set([
  'deliverables',
  'deliverable',
  'createDeliverable',
  'updateDeliverable',
  'removeDeliverable',
  'deliverableComments',
  'createDeliverableComment',
  'replyDeliverableComment',
  'setDeliverableCommentStatus',
  ...HISTORY_OPERATION_KINDS,
  ...DECISION_OPERATION_KINDS,
  ...SHORTCUT_OPERATION_KINDS,
  ...CORRECTION_OPERATION_KINDS,
])

export const isDeliverablesOperation = (
  op: { kind?: unknown } | null | undefined,
): op is DeliverablesOperation => typeof op?.kind === 'string' && OPERATION_KINDS.has(op.kind)

const SEGMENT = /^[\w.:-]{1,128}$/u
const ID = /^[a-f0-9-]{36}$/u

const KIND = new Set<unknown>(DELIVERABLE_KINDS)
const STATUS = new Set<unknown>(DELIVERABLE_STATUSES)

export const isDeliverableKind = (value: unknown): value is DeliverableKind => KIND.has(value)
export const isDeliverableStatus = (value: unknown): value is DeliverableStatus => STATUS.has(value)

const fail = (message: string): never => {
  throw new Error(message)
}

/** Whether a value is a project or deliverable id, as the server makes them. */
export const isDeliverableId = (value: unknown): value is string =>
  typeof value === 'string' && ID.test(value)

const uuid = (value: unknown): string => (isDeliverableId(value) ? value : fail('Invalid id'))

const teamIdValue = (value: unknown): string =>
  typeof value === 'string' && SEGMENT.test(value) ? value : fail('Invalid id')

const folderValue = (value: unknown): string => {
  if (value === undefined) return ''

  return typeof value === 'string' && isFolder(value) ? value : fail('Invalid folder')
}

const titleValue = (value: unknown): string => {
  const title = typeof value === 'string' ? value.trim() : ''

  return title && title.length <= DELIVERABLE_LIMITS.title ? title : fail('Invalid title')
}

const kindValue = (value: unknown): DeliverableKind =>
  isDeliverableKind(value) ? value : fail('Invalid kind')

const statusValue = (value: unknown): DeliverableStatus =>
  isDeliverableStatus(value) ? value : fail('Invalid status')

const contentValue = (value: unknown): string => {
  const text = value === undefined ? '' : value

  return typeof text === 'string' &&
    new TextEncoder().encode(text).length <= DELIVERABLE_LIMITS.contentBytes
    ? text
    : fail('Invalid content')
}

const linkValue = (value: unknown): string | null => {
  if (value === undefined || value === null) return null

  return typeof value === 'string' && isWebLink(value) ? value : fail('Invalid link')
}

const revisionValue = (value: unknown): number =>
  Number.isSafeInteger(value) && (value as number) >= 1
    ? (value as number)
    : fail('Invalid revision')

const clean = (value: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined))

/** The authenticated route for a deliverables operation; the renderer's value is checked. */
export function deliverablesRequest(
  teamId: string,
  op: DeliverablesOperation,
): { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string; body?: unknown } {
  const team = teamIdValue(teamId)
  const base = `/teams/${encodeURIComponent(team)}/mexerica-project-deliverables`
  const unchecked = op as DeliverablesOperation | null | undefined

  if (!unchecked) throw new Error('Invalid deliverables request')
  if (isHistoryOperation(unchecked)) return historyRequest(base, unchecked, uuid)
  if (isShortcutOperation(unchecked)) return shortcutRequest(base, unchecked, uuid)
  if (isCorrectionOperation(unchecked))
    return correctionRequest(base, unchecked, uuid, revisionValue)
  switch (unchecked.kind) {
    case 'deadlineAlerts':
    case 'readDeliveryCheck':
    case 'saveDeliveryCheck':
      return decisionRequest(base, unchecked, uuid, revisionValue)
    case 'deliverables': {
      const project = uuid(unchecked.projectId)
      const query = new URLSearchParams()
      const filter = unchecked.filter ?? {}

      if (filter.kind !== undefined) query.set('kind', kindValue(filter.kind))
      if (filter.status !== undefined) query.set('status', statusValue(filter.status))
      if (filter.folder !== undefined && filter.folder !== '')
        query.set('folder', folderValue(filter.folder))
      const tail = query.toString()
      const suffix = tail ? `?${tail}` : ''

      return { method: 'GET', path: `${base}/${project}${suffix}` }
    }
    case 'deliverable':
      return {
        method: 'GET',
        path: `${base}/${uuid(unchecked.projectId)}/${uuid(unchecked.deliverableId)}`,
      }
    case 'createDeliverable': {
      const draft = unchecked.draft as Partial<DeliverableDraft> | null

      if (!draft) throw new Error('Invalid deliverable')
      const kind = kindValue(draft.kind)
      const link = linkValue(draft.link)

      if (link !== null && kind !== 'file') throw new Error('Only a file has a link')

      return {
        method: 'POST',
        path: `${base}/${uuid(unchecked.projectId)}`,
        body: clean({
          kind,
          title: titleValue(draft.title),
          folder: folderValue(draft.folder),
          status: draft.status === undefined ? 'todo' : statusValue(draft.status),
          content: contentValue(draft.content),
          ...(link === null ? {} : { link }),
        }),
      }
    }
    case 'updateDeliverable': {
      const changes = unchecked.changes as Partial<DeliverableChanges> | null

      if (!changes) throw new Error('Invalid deliverable')
      const built: Record<string, unknown> = {}
      let kind: DeliverableKind | undefined

      if (changes.kind !== undefined) {
        const nextKind = kindValue(changes.kind)

        kind = nextKind
        built.kind = nextKind
      }
      if (changes.title !== undefined) built.title = titleValue(changes.title)
      if (changes.folder !== undefined) built.folder = folderValue(changes.folder)
      if (changes.status !== undefined) built.status = statusValue(changes.status)
      if (changes.content !== undefined) built.content = contentValue(changes.content)
      if (changes.link !== undefined) {
        const link = linkValue(changes.link)

        if (link !== null && kind !== undefined && kind !== 'file')
          throw new Error('Only a file has a link')
        built.link = link
      }

      return {
        method: 'PATCH',
        path: `${base}/${uuid(unchecked.projectId)}/${uuid(unchecked.deliverableId)}`,
        body: { expectedRevision: revisionValue(unchecked.expectedRevision), ...built },
      }
    }
    case 'removeDeliverable':
      return {
        method: 'DELETE',
        path: `${base}/${uuid(unchecked.projectId)}/${uuid(unchecked.deliverableId)}?expectedRevision=${String(revisionValue(unchecked.expectedRevision))}`,
      }
    case 'deliverableComments':
    case 'createDeliverableComment':
    case 'replyDeliverableComment':
    case 'setDeliverableCommentStatus':
      return commentRequest(
        `${base}/${uuid(unchecked.projectId)}/${uuid(unchecked.deliverableId)}/comments`,
        unchecked,
        uuid,
      )
  }
  throw new Error('Invalid deliverables request')
}
