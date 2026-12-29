// Every write to a device app carries an idempotency key (MEP-194). The key is the same for the
// same change asked in the same turn, so a call that comes again is answered with what the first
// one did, and a write whose outcome is unknown is never run twice: it answers `unconfirmed`.
import { createHash } from 'node:crypto'

import { operationKind } from './policy'
import { refusal } from './transport'

import type { DeviceAppCall, DeviceAppResult } from './transport'
import type { DeviceAppId } from './types'

export const UNCONFIRMED =
  'Whether this change was saved could not be confirmed. Do not repeat it: tell the person and ask them to check the app.'

/** What a Mac is asked for: an app of a bot's, or the Maintenance Bot's read-only analysis. */
export type MacSubject = DeviceAppId | 'storage'

/** Whether this operation creates, changes, completes or deletes something on the device. */
export function isWrite(app: MacSubject, op: string): boolean {
  if (app === 'storage') return false
  const kind = operationKind(app, op)

  return kind === 'create' || kind === 'change'
}

/**
 * What a call answers once the device may have run it but no usable answer came back: a write is
 * `unconfirmed` and must not be repeated, a read is a plain failure.
 */
export function unknownOutcome(
  call: { app: MacSubject; op: string },
  message: string,
): DeviceAppResult {
  return isWrite(call.app, call.op)
    ? refusal('unconfirmed', UNCONFIRMED)
    : refusal('failed', message)
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort((left, right) => left.localeCompare(right))
        .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
    )

  return value
}

export type WriteScope = { session: string; turn: string; app: DeviceAppId; op: string }

/** The key of one change in one turn: the same arguments give the same key. */
export function writeKey(scope: WriteScope, args: Record<string, unknown>): string {
  const material = JSON.stringify([scope.session, scope.turn, scope.app, scope.op, canonical(args)])

  return `w_${createHash('sha256').update(material).digest('hex').slice(0, 40)}`
}

/** The arguments a write goes out with: the bot never picks the key, the server does. */
export function withWriteKey(scope: WriteScope, args: Record<string, unknown>) {
  if (!isWrite(scope.app, scope.op)) return args
  const { idempotencyKey: _ignored, ...rest } = args

  return { ...rest, idempotencyKey: writeKey(scope, rest) }
}
