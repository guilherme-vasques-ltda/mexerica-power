import type { HomeHttpRequest } from '../home/contract.ts'

export type RoutineNoticeOperation = { kind: 'routineNotice'; triggerId: string } & (
  | { action?: 'read' }
  | { action: 'code'; destinationKey: string }
  | { action: 'set'; destinationKey: string | null; code: string }
)

export function routineNoticeRequest(
  base: string,
  operation: RoutineNoticeOperation,
): HomeHttpRequest {
  if (!/^[a-f0-9]{24}$/u.test(operation.triggerId)) throw new Error('Invalid automation')
  const path = `${base}/routine-notice/${operation.triggerId}`

  if (operation.action === undefined || operation.action === 'read') return { method: 'GET', path }
  if (operation.action === 'set' && operation.destinationKey === null)
    return { method: 'PUT', path, body: { destinationKey: null } }
  if (!('destinationKey' in operation) || !/^[a-f0-9]{64}$/u.test(operation.destinationKey ?? ''))
    throw new Error('Invalid notice destination')
  const { destinationKey } = operation

  if (operation.action === 'code')
    return { method: 'POST', path: `${path}/code`, body: { destinationKey } }
  if (operation.action === 'set' && /^\d{6}$/u.test(operation.code))
    return { method: 'PUT', path, body: { destinationKey, code: operation.code } }
  throw new Error('Invalid notice confirmation')
}
