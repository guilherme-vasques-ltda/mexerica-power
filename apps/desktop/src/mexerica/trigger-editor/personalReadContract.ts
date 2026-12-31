// The renderer chooses an operation, never an arbitrary route through the desktop bridge.
import type { HomeHttpRequest } from '../home/contract.ts'

export const personalDelayMinutes = [5, 15, 30, 60, 360] as const
export type PersonalDelayMinutes = (typeof personalDelayMinutes)[number]

export type PersonalReadArea = 'notes' | 'people' | 'tasks'
export type PersonalReadScope =
  | { area: 'notes'; category: string | null }
  | { area: 'tasks'; listId: string | null }
  | { area: 'people'; personId: string | null; name: boolean; dateLabel: string | null }

export type PersonalReadReceipt = { receipt: string; version: string | null; until: number }

type ReadReviewInput = {
  triggerId: string
  scope: PersonalReadScope
  basis: string
  editorRevision: number
  creation: number | null
}

export type PersonalReadOperation = {
  kind: 'personalRoutineReads'
  request:
    | { action: 'list' | 'revokeAll' }
    | { action: 'read' | 'revokeRoutine'; triggerId: string }
    | {
        action: 'setMaxDelay'
        triggerId: string
        editorRevision: number
        minutes: PersonalDelayMinutes | null
      }
    | { action: 'ordinary'; triggerId: string; editorRevision: number }
    | { action: 'revokeArea'; triggerId: string; area: PersonalReadArea }
    | { action: 'readResult'; triggerId: string; resultId: string }
    | ({ action: 'preview' } & ReadReviewInput)
    | ({ action: 'confirm' } & ReadReviewInput & PersonalReadReceipt)
}

const id = /^[a-f\d]{24}$/u
const areas = ['notes', 'people', 'tasks']
const boundedText = (value: unknown, max: number) =>
  value === null || (typeof value === 'string' && value.length <= max)

function checkedScope(scope: PersonalReadScope) {
  if (scope?.area === 'notes' && boundedText(scope.category, 40))
    return { area: scope.area, category: scope.category }
  if (scope?.area === 'tasks' && boundedText(scope.listId, 128))
    return { area: scope.area, listId: scope.listId }
  if (
    scope?.area === 'people' &&
    boundedText(scope.personId, 128) &&
    typeof scope.name === 'boolean' &&
    boundedText(scope.dateLabel, 80)
  )
    return {
      area: scope.area,
      personId: scope.personId,
      name: scope.name,
      dateLabel: scope.dateLabel,
    }
  throw new Error('Invalid read scope')
}

export function personalReadRequest(
  base: string,
  request: PersonalReadOperation['request'],
): HomeHttpRequest {
  const root = `${base}/personal-reads`

  if (request?.action === 'list') return { method: 'GET', path: root }
  if (request?.action === 'revokeAll') return { method: 'DELETE', path: root }
  if (!request || !('triggerId' in request) || !id.test(request.triggerId))
    throw new Error('Invalid automation')
  const path = `${root}/${request.triggerId}`

  switch (request.action) {
    case 'read':
      return { method: 'GET', path }
    case 'setMaxDelay':
      if (
        !Number.isSafeInteger(request.editorRevision) ||
        request.editorRevision < 0 ||
        (request.minutes !== null && !personalDelayMinutes.includes(request.minutes))
      )
        throw new Error('Invalid late run limit')

      return {
        method: 'POST',
        path: `${path}/late`,
        body: { editorRevision: request.editorRevision, minutes: request.minutes },
      }
    case 'ordinary':
      if (!Number.isSafeInteger(request.editorRevision) || request.editorRevision < 0)
        throw new Error('Invalid editor revision')

      return {
        method: 'POST',
        path: `${path}/ordinary`,
        body: { editorRevision: request.editorRevision },
      }
    case 'revokeRoutine':
      return { method: 'DELETE', path }
    case 'revokeArea':
      if (!areas.includes(request.area)) throw new Error('Invalid area')

      return { method: 'DELETE', path: `${path}/area/${request.area}` }
    case 'readResult':
      if (!id.test(request.resultId)) throw new Error('Invalid result')

      return { method: 'GET', path: `${path}/result/${request.resultId}` }
    case 'preview':
    case 'confirm': {
      const { basis, scope, editorRevision, creation } = request

      if (typeof basis !== 'string' || !/^[a-f\d]{64}$/u.test(basis))
        throw new Error('Invalid review')
      if (
        !Number.isSafeInteger(editorRevision) ||
        editorRevision < 0 ||
        (creation !== null && (!Number.isSafeInteger(creation) || creation < 1))
      )
        throw new Error('Invalid review revision')
      const body = { basis, scope: checkedScope(scope), editorRevision, creation }

      if (request.action === 'preview') return { method: 'POST', path: `${path}/preview`, body }
      const { receipt, version, until } = request

      if (
        typeof receipt !== 'string' ||
        !/^[a-f\d]{64}$/u.test(receipt) ||
        !boundedText(version, 36) ||
        !Number.isSafeInteger(until)
      )
        throw new Error('Invalid review')

      return { method: 'POST', path, body: { ...body, receipt, version, until } }
    }
    default:
      throw new Error('Invalid read request')
  }
}
