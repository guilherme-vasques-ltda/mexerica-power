import {
  bool,
  counter,
  finite,
  id,
  label,
  literal,
  positive,
  record,
  refine,
  scope,
  union,
  type Infer,
  type Guard,
} from './schema.ts'

import { consistentEvidence, evidenceFields, isActionVia } from './evidence.ts'

export {
  ACTION_VIAS,
  OBSERVED_SUMMARIES,
  isActionVia,
  isObservedSummary,
  isActionEvidence,
  type ActionVia,
  type ObservedSummary,
  type ActionEvidence,
} from './evidence.ts'

export const isCuaGateResult = union(
  record({ kind: literal('allowed') }),
  record({ kind: literal('busy_human'), status: literal(409) }),
  record({ kind: literal('policy_denied'), status: literal(403) }),
  record({ kind: literal('comm_error') }),
)
export type CuaGateResult = Infer<typeof isCuaGateResult>

export const isErrorCode = literal(
  'busy_human',
  'policy_denied',
  'comm_error',
  'invalid_command',
  'stale_generation',
  'forbidden_surface',
  'secure_input',
  'tap_lost',
  'byok_unavailable',
  'cloud_unavailable',
  'consent_required',
  'budget_exhausted',
  'approval_expired',
  'approval_invalid',
  'target_changed',
  'target_ambiguous',
  'target_not_found',
  'cancelled',
  'driver_error',
  'verification_failed',
)
export type SkybergaErrorCode = Infer<typeof isErrorCode>

export const SKYBERGA_MODES = Object.freeze(['show', 'background', 'act'] as const)
export const isSessionMode = literal(...SKYBERGA_MODES)
export type SessionMode = Infer<typeof isSessionMode>
export const isMode = isSessionMode
export const isExecutionMode = literal('background', 'act')
export type ExecutionMode = Infer<typeof isExecutionMode>

// A setting is a ceiling, never a grant. Only an explicit setMode changes the mode.
export function allowsSessionMode(mode: unknown, allowAct: unknown): boolean {
  return mode === 'show' || (isExecutionMode(mode) && allowAct === true)
}

export const isSkybergaGrant = record({
  ...scope,
  deviceId: id,
  userId: id,
  conversationId: id,
  mode: isMode,
})
export type SkybergaGrant = Infer<typeof isSkybergaGrant>

// Compare the grant attached to this request with main's current dedicated grant.
export function hasExecutionGrant(
  current: unknown,
  requested: unknown,
  allowAct: unknown,
): boolean {
  return (
    isSkybergaGrant(current) &&
    isSkybergaGrant(requested) &&
    isExecutionMode(current.mode) &&
    allowsSessionMode(current.mode, allowAct) &&
    current.mode === requested.mode &&
    current.sessionId === requested.sessionId &&
    current.generation === requested.generation &&
    current.userId === requested.userId &&
    current.deviceId === requested.deviceId &&
    current.conversationId === requested.conversationId
  )
}

const positiveId = refine(counter, (n) => n > 0)
const windowIdentity = { windowId: positiveId, appPid: positiveId }
export const isBounds = record({ x: finite, y: finite, width: positive, height: positive })
export type Bounds = Infer<typeof isBounds>
const geometry = { ...windowIdentity, displayId: id, bounds: isBounds, scale: positive }
const semantic = record({
  role: id,
  redactedLabel: label,
  hierarchy: (v: unknown): v is string[] =>
    Array.isArray(v) && v.length <= 64 && Array.from(v).every(id),
  relativeBounds: isBounds,
})
const displayText = refine(label, (text) => text.trim().length > 0)
export const isOverlayTarget = record({
  ...geometry,
  snapshotId: id,
  semantic,
  appName: displayText,
  redactedWindowTitle: union(displayText, literal(null)),
})
export type OverlayTarget = Infer<typeof isOverlayTarget>

export const CROP_TTL_MS = 60_000

// Local preview handle only. No path, bytes, AXValue or renderer-provided geometry.
export const isCropRef = refine(id, (ref) => /^crop-[a-zA-Z0-9_-]+$/.test(ref))
export const isPointingSelection = record({
  ...geometry,
  selectionId: id,
  recipientName: displayText,
  redactionCount: counter,
  createdAt: counter,
  ax: union(semantic, literal(null)),
  cropPreviewRef: isCropRef,
  confirmation: literal('pending'),
})
export type PointingSelection = Infer<typeof isPointingSelection>

// Require a positive check BEFORE asking for geometry, AX or pixels.
export const canCapture = record({
  systemForbidden: literal(false),
  userForbidden: literal(false),
  secureInput: literal(false),
  tapActive: literal(true),
})

const webUrl = (v: unknown): v is string => {
  if (typeof v !== 'string' || v.length > 8192) return false
  try {
    const url = new URL(v)
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username &&
      !url.password &&
      url.href === v
    )
  } catch {
    return false
  }
}
// The only exception to same-origin binding is an empty, newly isolated tab.
// It may navigate once to the HTTPS root displayed in the approval ticket.
export function isBrowserStartOrigin(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 200 || !value.startsWith('https://')) return false
  try {
    const { origin, hostname, port } = new URL(value)
    const parts = hostname.split('.')
    const suffix = parts.at(-1) ?? ''
    return (
      origin === value &&
      !port &&
      parts.length >= 2 &&
      /^[a-z]{2,63}$/.test(suffix) &&
      !['local', 'localhost', 'internal'].includes(suffix) &&
      parts.every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))
    )
  } catch {
    return false
  }
}

export const isBrowserBinding = refine(
  record({
    target_id: id,
    tab_id: id,
    url: union(webUrl, literal('about:blank')),
    origin: label,
    mutation_allowed: bool,
    profile: union(
      record({ authenticated: literal(false) }),
      record({ authenticated: literal(true), authorizationId: id }),
    ),
  }),
  (b) =>
    b.url === 'about:blank'
      ? b.mutation_allowed && !b.profile.authenticated && isBrowserStartOrigin(b.origin)
      : new URL(b.url).origin === b.origin,
)
const browser = refine(isBrowserBinding, (b) => b.url !== 'about:blank')
export const isPreparedBrowser = refine(
  record({
    pid: positiveId,
    windowId: positiveId,
    method: literal('exact'),
    browser: isBrowserBinding,
    target: isOverlayTarget,
  }),
  ({ pid, windowId, target, browser: b }) =>
    pid > 1 &&
    pid === target.appPid &&
    windowId === target.windowId &&
    target.semantic.role === 'AXWindow' &&
    target.semantic.redactedLabel === '' &&
    target.redactedWindowTitle === null &&
    isBrowserStartOrigin(b.origin) &&
    b.mutation_allowed &&
    !b.profile.authenticated &&
    (b.url === 'about:blank' || b.url === b.origin + '/'),
)
export type BrowserBinding = Infer<typeof browser>

const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 8192
// Logical v1 actions, never raw MCP calls. No run_steps, run_script, local_cua.code or local_browser.eval.
const noArgs: (v: unknown) => v is Record<string, never> = record({})
const actions = {
  show: noArgs,
  // With `to`, the press ends over that other control of the same window: a drag.
  click: record(
    { button: literal('left', 'right', 'double') },
    { to: record({ role: id, redactedLabel: displayText }) },
  ),
  type_text: record({ text }, { replace: literal(true) }),
  scroll: record({
    direction: literal('up', 'down'),
    amount: refine(counter, (n) => n > 0 && n <= 10),
  }),
  get_browser_state: noArgs,
  browser_click: noArgs,
  browser_type: record({ text }),
  browser_navigate: record({ url: webUrl }),
}
export type Action = keyof typeof actions
export const ACTION_ALLOWLIST = Object.freeze(Object.keys(actions) as Action[])
export const isAction = (v: unknown): v is Action =>
  typeof v === 'string' && Object.hasOwn(actions, v)

const intent = { requestId: id, grant: isSkybergaGrant, target: isOverlayTarget }
const native = literal(null)
function actionIntent<A extends Action, B extends typeof browser | typeof native>(
  name: A,
  binding: B,
) {
  return record({ ...intent, action: literal(name), args: actions[name], browser: binding })
}
export const isActionIntent = refine(
  union(
    actionIntent('show', native),
    actionIntent('click', native),
    actionIntent('type_text', native),
    actionIntent('scroll', native),
    actionIntent('get_browser_state', browser),
    actionIntent('browser_click', browser),
    actionIntent('browser_type', browser),
    refine(
      actionIntent('browser_navigate', isBrowserBinding),
      (v) =>
        v.browser.url !== 'about:blank' ||
        (v.args.url === v.browser.origin + '/' && v.target.semantic.role === 'AXWindow'),
    ),
  ),
  (v) =>
    v.action === 'show' ||
    v.action === 'get_browser_state' ||
    (isExecutionMode(v.grant.mode) && (!v.browser || v.browser.mutation_allowed)),
)
export type ActionIntent = Infer<typeof isActionIntent>

export function allowsActionVia(mode: unknown, via: unknown): boolean {
  return (
    isExecutionMode(mode) &&
    isActionVia(via) &&
    (mode === 'act' || (via !== 'hid-events' && via !== 'paste-protected'))
  )
}

export function createActionResultGuards<E extends string>(isErrorCode: Guard<E>) {
  const result = { ...scope, requestId: id, action: isAction }
  const isActionResult = refine(
    union(
      record(
        {
          ...result,
          status: literal('completed'),
          verification: literal('verified'),
          uncertainExecution: literal(false),
        },
        evidenceFields,
      ),
      record(
        {
          ...result,
          status: literal('cancelled', 'failed'),
          verification: literal('not_dispatched'),
          uncertainExecution: literal(false),
          error: isErrorCode,
        },
        evidenceFields,
      ),
      record(
        {
          ...result,
          status: literal('cancelled', 'failed'),
          verification: literal('unknown', 'mismatch'),
          uncertainExecution: literal(true),
          error: isErrorCode,
        },
        evidenceFields,
      ),
    ),
    (r) =>
      consistentEvidence({
        verified: r.verification === 'verified',
        observedSummary: r.observedSummary,
      }) &&
      (r.verified === undefined || r.verified === (r.verification === 'verified')) &&
      (r.verification !== 'not_dispatched' ||
        (r.via === undefined && r.observedSummary === undefined)) &&
      (r.via === undefined || (r.action !== 'show' && r.action !== 'get_browser_state')),
  )
  type ActionResult = Infer<typeof isActionResult>

  function isActionResultFor(intent: unknown, value: unknown): value is ActionResult {
    return (
      isActionIntent(intent) &&
      isActionResult(value) &&
      value.sessionId === intent.grant.sessionId &&
      value.generation === intent.grant.generation &&
      value.requestId === intent.requestId &&
      value.action === intent.action &&
      (value.via === undefined || allowsActionVia(intent.grant.mode, value.via))
    )
  }

  return { isActionResult, isActionResultFor }
}

export const { isActionResult, isActionResultFor } = createActionResultGuards(isErrorCode)
export type ActionResult = Infer<typeof isActionResult>

export const APPROVAL_TTL_MS = 20_000
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
/** Why the fixed lock stopped this action: only the class, never the text that matched. */
export const isApprovalLock = literal('password', 'vault', 'payment')
export type ApprovalLock = Infer<typeof isApprovalLock>
export const isApprovalChallenge = refine(
  record(
    {
      ...scope,
      ...windowIdentity,
      ticketId: id,
      requestId: id,
      action: isAction,
      argsHash: hash,
      targetHash: hash,
      issuedAt: counter,
      expiresAt: counter,
      decision: literal('pending'),
      redactedSummary: displayText,
    },
    { lock: isApprovalLock },
  ),
  (c) => c.expiresAt - c.issuedAt === APPROVAL_TTL_MS,
)
export type ApprovalChallenge = Infer<typeof isApprovalChallenge>
