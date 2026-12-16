import { isBounds, isCropRef } from './actions.ts'
import {
  bool,
  counter,
  id,
  label,
  literal,
  record,
  refine,
  scope,
  union,
  type Infer,
} from './schema.ts'

export const SKYBERGA_MAX_PINS = 5
export const isPointRegion = refine(isBounds, (b) => b.width >= 16 && b.height >= 16)

export const isPointPin = refine(
  record(
    {
      pinId: id,
      index: literal(1, 2, 3, 4, 5),
      kind: literal('ax', 'region'),
      bounds: isBounds,
      appName: refine(label, (name) => name.trim().length > 0),
      elementLabel: label,
      capturedAt: counter,
    },
    { cropRef: isCropRef },
  ),
  (pin) => pin.kind === 'ax' || isPointRegion(pin.bounds),
)
export type PointPin = Infer<typeof isPointPin>

export function isPointPins(value: unknown): value is readonly PointPin[] {
  if (
    !Array.isArray(value) ||
    value.length > SKYBERGA_MAX_PINS ||
    Reflect.ownKeys(value).length !== value.length + 1
  )
    return false
  const ids = new Set<string>()
  const indices = new Set<number>()
  for (const pin of value) {
    if (!isPointPin(pin) || ids.has(pin.pinId) || indices.has(pin.index)) return false
    ids.add(pin.pinId)
    indices.add(pin.index)
  }
  return true
}

// Main resolves the current AX hit and owns identifiers, timestamps and crop handles.
export const isPointPinCommand = union(
  record({ ...scope, type: literal('addAxPin') }),
  record({ ...scope, type: literal('clearPins') }),
  record({ ...scope, type: literal('addRegionPin'), bounds: isPointRegion }),
  record({ ...scope, type: literal('removePin'), pinId: id }),
)
export type PointPinCommand = Infer<typeof isPointPinCommand>

export const isPointPasteBlockedReason = literal(
  'target_protected',
  'window_changed',
  'sensitive_input',
  'target_unavailable',
  'paste_not_allowed',
)
export type PointPasteBlockedReason = Infer<typeof isPointPasteBlockedReason>

const reply = {
  id,
  text: (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0,
  createdAt: counter,
}
export const isPointReply = union(
  record({ ...reply, canPasteToTarget: literal(true) }),
  record(
    { ...reply, canPasteToTarget: literal(false) },
    { pasteBlockedReason: isPointPasteBlockedReason },
  ),
)
export type PointReply = Infer<typeof isPointReply>

export const isPointReplyAction = literal('copy', 'paste_to_target', 'open_conversation')
export type PointReplyAction = Infer<typeof isPointReplyAction>
const request = { ...scope, replyId: id, action: isPointReplyAction }
export const isPointReplyCommand = record(request)
export type PointReplyCommand = Infer<typeof isPointReplyCommand>

const commonFailure = literal('stale_generation', 'stale_reply', 'policy_denied', 'comm_error')
export const isPointReplyResult = union(
  record({ ...request, ok: literal(true) }),
  record({ ...request, ok: literal(false), reason: commonFailure }),
  record({
    ...request,
    action: literal('paste_to_target'),
    ok: literal(false),
    reason: isPointPasteBlockedReason,
  }),
)
export type PointReplyResult = Infer<typeof isPointReplyResult>

const positiveId = refine(counter, (n) => n > 0)
const windowIdentity = record({
  appPid: positiveId,
  windowId: positiveId,
  surfaceIdentity: (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0,
})
// Private main-process evidence. Neither the command nor the snapshot accepts these fields.
export const isPointPasteFacts = record({
  expectedWindow: windowIdentity,
  currentWindow: windowIdentity,
  targetProtected: bool,
  sensitiveInput: bool,
})
export type PointPasteFacts = Infer<typeof isPointPasteFacts>

export function pointPasteBlocker(facts: unknown): PointPasteBlockedReason | null {
  if (!isPointPasteFacts(facts)) return 'target_unavailable'
  if (facts.targetProtected) return 'target_protected'
  if (facts.sensitiveInput) return 'sensitive_input'
  const { expectedWindow: expected, currentWindow: current } = facts
  if (
    expected.appPid !== current.appPid ||
    expected.windowId !== current.windowId ||
    expected.surfaceIdentity !== current.surfaceIdentity
  )
    return 'window_changed'
  return null
}

export const SKYBERGA_POINT_IPC = Object.freeze({
  pins: 'skyberga:v2:point:pins',
  reply: 'skyberga:v2:point:reply',
} as const)
