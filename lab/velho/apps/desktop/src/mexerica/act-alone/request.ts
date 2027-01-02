import { ACTION_ID, ALONE_KINDS } from './types.ts'

import type { AloneOperation } from './types.ts'
import type { BergaHttpRequest } from '../berga/types.ts'

function changeBody(value: unknown) {
  const { off, kind, ask } = (value ?? {}) as Record<string, unknown>

  if (typeof off === 'boolean') return { off }
  const known = ALONE_KINDS.find((each) => each === kind)

  if (!known || typeof ask !== 'boolean') throw new Error('Invalid choice')

  return { kind: known, ask }
}

/** Main's check: only the choice's own fields and an action's id reach the server. */
export function aloneRequest(base: string, op: AloneOperation): BergaHttpRequest {
  if (op.kind === 'alone') return { method: 'GET', path: `${base}/alone` }
  if (op.kind === 'setAlone')
    return { method: 'PUT', path: `${base}/alone`, body: changeBody(op.change) }
  const id: unknown = op.id

  if (typeof id !== 'string' || !ACTION_ID.test(id)) throw new Error('Invalid id')
  const path = `${base}/actions/${id}`

  return op.kind === 'action'
    ? { method: 'GET', path }
    : { method: 'POST', path: `${path}/undo`, body: {} }
}
