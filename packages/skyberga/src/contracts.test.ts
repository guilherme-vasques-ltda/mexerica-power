import { expect, test } from 'bun:test'
import * as legacy from './index.ts'
import { createApprovalSlot } from './approval.ts'
import {
  busySessionReply,
  createSkybergaFixtures,
  createV12Fixtures,
  v12Fixtures,
  FIXTURE_NOW,
  createPointFixtures,
  pointFixtures,
  skybergaFixtures as fixtures,
} from './fixtures.ts'
import {
  ACTION_VIAS,
  OBSERVED_SUMMARIES,
  DEFAULT_MODE,
  SKYBERGA_MODES,
  JEV_SOURCES,
  JEV_MODELS,
  allowsSessionMode,
  allowsActionVia,
  hasExecutionGrant,
  isExecutionMode,
  isSessionMode,
  isSkybergaGrant,
  isJevSource,
  isJevModel,
  isJevModelFor,
  isJevKeyStatus,
  isJevKeySource,
  hasJevKey,
  isKeyPromptArgs,
  keyPromptSource,
  isActionVia,
  isActionEvidence,
  isObservedSummary,
  isActionResultFor,
  ACTION_ALLOWLIST,
  APPROVAL_TTL_MS,
  CROP_TTL_MS,
  SKYBERGA_IPC,
  SKYBERGA_VERSION,
  SKYBERGA_MAX_PINS,
  SKYBERGA_POINT_IPC,
  SKYBERGA_CONTRACT_VERSION,
  checkPointPaste,
  isBounds,
  isCropRef,
  isPointPin,
  isPointPins,
  isPointPinCommand,
  isPointPinResult,
  isPointRegion,
  isPointReply,
  isPointReplyAction,
  isPointReplyCommand,
  isPointReplyResult,
  isPointPasteBlockedReason,
  isPointPasteFacts,
  type PointPasteFacts,
  type PointPinCommand,
  type PointReplyCommand,
  type PointReplyResult,
  canCapture,
  confirmsCurrentCrop,
  decisionRisk,
  isAction,
  isActionIntent,
  isActionResult,
  isApprovalChallenge,
  isCommandReply,
  isCuaGateResult,
  isDecisionConfig,
  isDecisionResult,
  isGuardEvent,
  isSessionCommand,
  isSessionSnapshot,
  type ActionIntent,
  type ApprovalResponse,
  type DecisionResult,
} from './v1.2.ts'

const scope = { sessionId: 'session-1', generation: 3 }
const grant = {
  ...scope,
  userId: 'user-1',
  deviceId: 'mac-1',
  conversationId: 'chat-1',
  mode: 'act',
} as const
const target = fixtures.acting.overlay
const intent = {
  requestId: 'request-1',
  grant,
  target,
  action: 'type_text',
  args: { text: 'Olá' },
  browser: null,
} satisfies ActionIntent
const browser = {
  target_id: 'target-1',
  tab_id: 'tab-1',
  origin: 'https://example.org',
  url: 'https://example.org/',
  mutation_allowed: true,
  profile: { authenticated: true, authorizationId: 'profile-consent' },
} as const
const web = { ...intent, action: 'browser_type', browser } satisfies ActionIntent
const fresh = { ...intent, target: { ...target, snapshotId: 'snapshot-2' } }

test('canonical HUD states are valid after IPC serialization and the demo clock is injectable', () => {
  for (const snapshot of Object.values(fixtures)) {
    expect(isSessionSnapshot(JSON.parse(JSON.stringify(snapshot)))).toBe(true)
    expect(isCommandReply({ ok: true, snapshot })).toBe(true)
  }
  expect(fixtures.idle.mode).toBe('show')
  expect(createSkybergaFixtures(100).awaiting_approval.approval.expiresAt).toBe(20100)
  expect(isSessionSnapshot({ ...fixtures.acting, mode: 'show' })).toBe(false)
  expect(isSessionSnapshot({ ...fixtures.awaiting_approval, generation: 4 })).toBe(false)
  expect(
    isSessionSnapshot({ ...fixtures.stopped, approval: fixtures.awaiting_approval.approval }),
  ).toBe(false)
  expect(isSessionSnapshot({ ...fixtures.idle, jevSource: 'byok' })).toBe(false)
  expect(isSessionSnapshot({ ...fixtures.idle, token: 'secret' })).toBe(false)
})

test('HUD exposes a safe action and target without rendering arguments or key fragments', () => {
  const { approval, overlay } = fixtures.awaiting_approval
  expect(isApprovalChallenge({ ...approval, redactedSummary: ' ' })).toBe(false)
  expect(isApprovalChallenge({ ...approval, args: { text: 'sensitive' } })).toBe(false)
  expect(
    isSessionSnapshot({ ...fixtures.awaiting_approval, overlay: { ...overlay, appName: '' } }),
  ).toBe(false)
  expect(isSessionSnapshot({ ...fixtures.acting, action: 'run_script' })).toBe(false)
  expect(isDecisionConfig({ ...fixtures.byok_ready.decision, lastFour: '4f2a' })).toBe(false)
})

test('session contention has no live snapshot or private data and errors respect the chosen source', () => {
  expect(isCommandReply(busySessionReply)).toBe(true)
  expect(isCommandReply({ ...busySessionReply, conversationId: 'private' })).toBe(false)
  expect(isSessionSnapshot({ ...fixtures.error_409, error: 'busy_session' })).toBe(false)
  expect(isSessionSnapshot({ ...fixtures.byok_unavailable, error: 'cloud_unavailable' })).toBe(
    false,
  )
  expect(isSessionSnapshot({ ...fixtures.byok_unavailable, error: 'budget_exhausted' })).toBe(false)
  expect(isSessionSnapshot({ ...fixtures.cloud_unavailable, error: 'byok_unavailable' })).toBe(
    false,
  )
})

test('only stopped sessions carry totals and uncertain execution has a separate count', () => {
  const { summary } = fixtures.stopped_uncertain
  expect(summary.uncertain).toBe(1)
  expect(isSessionSnapshot({ ...fixtures.idle, summary })).toBe(false)
  for (const uncertain of [-1, 0.5, undefined]) {
    expect(isSessionSnapshot({ ...fixtures.stopped, summary: { ...summary, uncertain } })).toBe(
      false,
    )
  }
})

test('renderer commands cannot submit grants, actions, credentials or crop bytes', () => {
  expect(isSessionCommand({ type: 'start', conversationId: 'chat-1' })).toBe(true)
  expect(isSessionCommand({ type: 'start', conversationId: 'chat-1', mode: 'act' })).toBe(false)
  for (const type of ['stop', 'pause', 'resume', 'beginPointing', 'endPointing']) {
    expect(isSessionCommand({ ...scope, type })).toBe(true)
    expect(isSessionCommand({ ...scope, type, grant })).toBe(false)
  }
  expect(isSessionCommand({ ...scope, type: 'setMode', mode: 'act' })).toBe(true)
  expect(isSessionCommand({ ...scope, type: 'act', intent })).toBe(false)
  const config = { ...scope, type: 'configureDecision', source: 'byok', consent: true }
  expect(isSessionCommand(config)).toBe(true)
  expect(isSessionCommand({ ...config, apiKey: 'secret' })).toBe(false)
})

test('guard events and execution uncertainty distinguish cancellation before and after dispatch', () => {
  for (const type of ['takeover', 'escape', 'secureInput', 'tapLost']) {
    const event = { ...scope, type, source: 'eventTap', timestamp: FIXTURE_NOW }
    expect(isGuardEvent(event)).toBe(true)
    expect(isGuardEvent({ ...event, timestamp: NaN })).toBe(false)
  }
  const cancelled = {
    ...scope,
    status: 'cancelled',
    requestId: 'req',
    action: 'click',
    error: 'cancelled',
  }
  for (const [verification, uncertainExecution] of [
    ['not_dispatched', false],
    ['unknown', true],
    ['mismatch', true],
  ]) {
    expect(isActionResult({ ...cancelled, verification, uncertainExecution })).toBe(true)
    expect(
      isActionResult({ ...cancelled, verification, uncertainExecution: !uncertainExecution }),
    ).toBe(false)
  }
})

test('overlay accepts multiple displays but rejects zero geometry and invalid identities', () => {
  const snapshot = fixtures.acting
  const bounds = { ...target.bounds, x: -120 }
  expect(isSessionSnapshot({ ...snapshot, overlay: { ...target, bounds } })).toBe(true)
  for (const change of [
    { scale: 0 },
    { windowId: 0 },
    { appPid: -1 },
    { bounds: { ...bounds, width: 0 } },
    { bounds: { ...bounds, y: Infinity } },
  ]) {
    expect(isSessionSnapshot({ ...snapshot, overlay: { ...target, ...change } })).toBe(false)
  }
})

test('gate distinguishes human contention, policy and communication failures', () => {
  expect(isCuaGateResult({ kind: 'allowed' })).toBe(true)
  expect(isCuaGateResult({ kind: 'comm_error' })).toBe(true)
  expect(isCuaGateResult({ kind: fixtures.error_409.error, status: 409 })).toBe(true)
  expect(isCuaGateResult({ kind: fixtures.error_403.error, status: 403 })).toBe(true)
  expect(isCuaGateResult({ kind: 'policy_denied', status: 409 })).toBe(false)
  expect(isCuaGateResult(true)).toBe(false)
})

test('allowlist is closed, with exact arguments and a dedicated grant', () => {
  expect(ACTION_ALLOWLIST).toEqual([
    'show',
    'click',
    'type_text',
    'scroll',
    'get_browser_state',
    'browser_click',
    'browser_type',
    'browser_navigate',
  ])
  for (const action of [
    'run_steps',
    'run_script',
    'local_cua.code',
    'local_browser.eval',
    'local_exec',
    'toString',
    '__proto__',
    'future_tool',
  ]) {
    expect(isAction(action)).toBe(false)
    expect(isActionIntent({ ...intent, action })).toBe(false)
  }
  expect(isActionIntent(intent)).toBe(true)
  expect(isActionIntent({ ...intent, args: { ...intent.args, code: 'raw' } })).toBe(false)
  expect(isActionIntent({ ...intent, grant: { ...grant, fullAccess: true } })).toBe(false)
  const show = { ...intent, grant: { ...grant, mode: 'show' } }
  expect(isActionIntent(show)).toBe(false)
  expect(isActionIntent({ ...show, action: 'show', args: {} })).toBe(true)
})

test('browser binding requires exact origin, mutation permission and authenticated profile consent', () => {
  expect(isActionIntent(web)).toBe(true)
  for (const change of [
    { origin: 'https://example.com' },
    { target_id: '' },
    { tab_id: '' },
    { mutation_allowed: false },
    { profile: { authenticated: true } },
  ]) {
    expect(isActionIntent({ ...web, browser: { ...browser, ...change } })).toBe(false)
  }
  expect(isActionIntent({ ...web, browser: null })).toBe(false)
  expect(
    isActionIntent({ ...web, action: 'browser_navigate', args: { url: 'javascript:alert(1)' } }),
  ).toBe(false)
  expect(
    isActionIntent({
      ...web,
      action: 'get_browser_state',
      args: {},
      browser: { ...browser, mutation_allowed: false },
    }),
  ).toBe(true)
})

function setup(initial: ActionIntent = intent) {
  let time = FIXTURE_NOW
  const slot = createApprovalSlot(() => time)
  const challenge = slot.issue(initial, 'Digitar no campo')
  const response: ApprovalResponse = {
    ...scope,
    type: 'respondApproval',
    ticketId: challenge.ticketId,
    decision: 'approve',
  }
  return {
    slot,
    challenge,
    response,
    advance: (ms: number) => {
      time += ms
    },
  }
}

test('one approval buys one reobservation and at most one matching dispatch', () => {
  const { slot, challenge, response, advance } = setup()
  expect(isApprovalChallenge(challenge)).toBe(true)
  expect(isApprovalChallenge({ ...challenge, expiresAt: challenge.expiresAt + 1 })).toBe(false)
  expect(isSessionCommand({ ...response, argsHash: challenge.argsHash })).toBe(false)
  expect(slot.respond({ ...response, generation: 4 })).toBe('approval_invalid')
  expect(slot.respond(response)).toBe('reobserve')
  expect(slot.respond(response)).toBe('approval_invalid')
  advance(19999)
  expect(slot.consume(response.ticketId, fresh)).toBe('approved')
  expect(slot.consume(response.ticketId, fresh)).toBe('approval_invalid')
})

test('the fixed lock reaches the card only as its class', () => {
  const { slot } = setup()
  const locked = slot.issue(fresh, 'Clicar em Pagar', 'payment')
  expect(isApprovalChallenge(locked)).toBe(true)
  expect(locked.lock).toBe('payment')
  expect('lock' in slot.issue(fresh, 'Clicar em Salvar')).toBe(false)
  expect(isApprovalChallenge({ ...locked, lock: 'card number 4111' })).toBe(false)
  expect(isApprovalChallenge({ ...locked, lock: null })).toBe(false)
})

test('ticket hashes are local to the controller and reissuing revokes the previous ticket', () => {
  const { slot, challenge, response } = setup(web)
  expect(challenge.argsHash).not.toBe(setup(web).challenge.argsHash)
  const replacement = slot.issue(web, 'Digitar no navegador')
  expect(slot.respond(response)).toBe('approval_invalid')
  expect(slot.respond({ ...response, ticketId: replacement.ticketId })).toBe('reobserve')
  expect(slot.consume(replacement.ticketId, { ...web, target: fresh.target })).toBe('approved')
})

test('20 seconds is exclusive both at response and after reobservation', () => {
  expect(APPROVAL_TTL_MS).toBe(20000)
  const before = setup()
  before.advance(20000)
  expect(before.slot.respond(before.response)).toBe('approval_expired')
  const after = setup()
  after.slot.respond(after.response)
  after.challenge.expiresAt += 60000
  after.advance(20000)
  expect(after.slot.consume(after.response.ticketId, fresh)).toBe('approval_expired')
})

test('missing approval, denial and explicit revocation block consumption', () => {
  for (const action of ['missing', 'deny', 'revoke']) {
    const { slot, response } = setup()
    if (action === 'deny') expect(slot.respond({ ...response, decision: 'deny' })).toBe('denied')
    if (action === 'revoke') {
      slot.respond(response)
      slot.revoke()
    }
    expect(slot.consume(response.ticketId, fresh)).toBe('approval_invalid')
  }
})

test('exact args, grant, action, request and fresh semantic target are bound even on failed attempts', () => {
  for (const change of [
    { ...fresh, args: { text: 'Olá ' } },
    { ...fresh, grant: { ...grant, generation: 4 } },
    { ...fresh, grant: { ...grant, conversationId: 'other' } },
    { ...fresh, action: 'click', args: { button: 'left' } } as const,
    { ...fresh, requestId: 'req-2' },
  ]) {
    const { slot, response } = setup()
    slot.respond(response)
    expect(slot.consume(response.ticketId, change)).toBe('approval_invalid')
    expect(slot.consume(response.ticketId, fresh)).toBe('approval_invalid')
  }
  for (const change of [
    target,
    { appName: 'Other' },
    { redactedWindowTitle: 'Different document' },
    { windowId: 99 },
    { appPid: 1 },
    { semantic: { ...target.semantic, redactedLabel: 'Excluir' } },
    {
      semantic: { ...target.semantic, relativeBounds: { ...target.semantic.relativeBounds, x: 1 } },
    },
  ]) {
    const { slot, response } = setup()
    slot.respond(response)
    expect(
      slot.consume(response.ticketId, { ...fresh, target: { ...fresh.target, ...change } }),
    ).toBe('target_changed')
  }
})

test('browser tab or target substitution after approval burns the ticket', () => {
  for (const change of [
    { tab_id: 'tab-2' },
    { target_id: 'target-2' },
    { url: 'https://example.org/new' },
  ]) {
    const { slot, response } = setup(web)
    slot.respond(response)
    expect(
      slot.consume(response.ticketId, {
        ...web,
        target: fresh.target,
        browser: { ...browser, ...change },
      }),
    ).toBe('target_changed')
  }
})

test('capture fails closed and only explicit confirmation of the current selection permits sending', () => {
  const check = {
    systemForbidden: false,
    userForbidden: false,
    secureInput: false,
    tapActive: true,
  }
  expect(canCapture(check)).toBe(true)
  for (const flag of Object.keys(check))
    expect(canCapture({ ...check, [flag]: flag !== 'tapActive' })).toBe(false)
  expect(canCapture({})).toBe(false)
  const current = fixtures.confirming_crop
  const command = {
    type: 'confirmPointingCrop',
    sessionId: current.sessionId,
    generation: current.generation,
    selectionId: current.selection.selectionId,
    confirmed: true,
  }
  expect(confirmsCurrentCrop(current, command, FIXTURE_NOW)).toBe(true)
  for (const extra of [
    { confirmed: false },
    { generation: 2 },
    { selectionId: 'other' },
    { bytes: 'raw' },
  ]) {
    expect(confirmsCurrentCrop(current, { ...command, ...extra }, FIXTURE_NOW)).toBe(false)
  }
  expect(confirmsCurrentCrop(fixtures.stopped, command, FIXTURE_NOW)).toBe(false)
  expect(confirmsCurrentCrop(current, command, FIXTURE_NOW - 1)).toBe(false)
  expect(CROP_TTL_MS).toBe(60_000)
  expect(confirmsCurrentCrop(current, command, FIXTURE_NOW + CROP_TTL_MS - 1)).toBe(true)
  expect(confirmsCurrentCrop(current, command, FIXTURE_NOW + CROP_TTL_MS)).toBe(false)
  const selection = current.selection
  for (const extra of [{ recipientName: ' ' }, { redactionCount: -1 }, { shieldBounds: [] }]) {
    expect(isSessionSnapshot({ ...current, selection: { ...selection, ...extra } })).toBe(false)
  }
  expect(
    isSessionSnapshot({
      ...current,
      selection: { ...selection, ax: { ...selection.ax, AXValue: 'secret' } },
    }),
  ).toBe(false)
  expect(
    isSessionSnapshot({
      ...current,
      selection: { ...selection, cropPreviewRef: 'file:///tmp/image' },
    }),
  ).toBe(false)
})

const pending = { ...scope, requestId: 'request-1', minConfidence: 0.8 }
const config = fixtures.byok_ready.decision
const result = {
  ...scope,
  source: 'byok',
  requestId: 'request-1',
  status: 'decided',
  confidence: 0.9,
  candidateId: 'btn',
  risk: 'allow',
} satisfies DecisionResult

test('Jev cannot lower any deterministic risk', () => {
  const risks = ['allow', 'approval', 'deny'] as const
  for (const [i, floor] of risks.entries())
    for (const [j, risk] of risks.entries()) {
      expect(decisionRisk(floor, config, pending, { ...result, risk })).toBe(risks[Math.max(i, j)]!)
    }
})

test('no silent fallback, secrets, stale answers or implicit permission on abstention or error', () => {
  expect(isDecisionConfig({ ...config, apiKey: 'secret' })).toBe(false)
  expect(isDecisionResult({ ...result, confidence: 1.1 })).toBe(false)
  expect(decisionRisk('allow', fixtures.byok_unavailable.decision, pending, result)).toBe('deny')
  expect(decisionRisk('allow', { ...config, consent: false }, pending, result)).toBe('deny')
  const context = { ...scope, source: 'byok', requestId: result.requestId }
  for (const answer of [
    { ...result, source: 'cloud' },
    { ...result, generation: 2 },
    { ...result, requestId: 'old' },
    { ...result, confidence: 0.79 },
    { ...context, status: 'abstained', reason: 'no_match', confidence: 0.9 },
    { ...context, status: 'error', code: 'timeout' },
  ]) {
    expect(isDecisionResult(answer)).toBe(true)
    expect(decisionRisk('allow', config, pending, answer)).toBe('deny')
  }
})

test('IPC v2 requires a boolean canResume only on paused snapshots, never on commands', () => {
  expect(SKYBERGA_VERSION).toBe(2)
  expect(SKYBERGA_IPC).toEqual({
    getSnapshot: 'skyberga:v2:getSnapshot',
    command: 'skyberga:v2:command',
    snapshot: 'skyberga:v2:snapshot',
  })
  for (const snapshot of Object.values(fixtures)) {
    const paused = snapshot.state === 'paused_human'
    for (const canResume of [true, false]) {
      expect(isSessionSnapshot({ ...snapshot, canResume })).toBe(paused)
    }
  }
  const { canResume, ...oldPause } = fixtures.secure_input
  expect(canResume).toBe(false)
  expect(isSessionSnapshot(oldPause)).toBe(false)
  for (const value of [undefined, null, 0, 'true']) {
    expect(isSessionSnapshot({ ...oldPause, canResume: value })).toBe(false)
  }
  expect(isSessionCommand({ ...scope, type: 'resume', canResume: true })).toBe(false)
})

const { dragging, answered, blocked } = pointFixtures
const [axPin, regionPin] = dragging.pins
const pointScope = { sessionId: dragging.sessionId, generation: dragging.generation }
const paste = {
  ...pointScope,
  replyId: answered.pointReply.id,
  action: 'paste_to_target',
} satisfies PointReplyCommand
const expectedWindow = { appPid: 12, windowId: 7, surfaceIdentity: 'window-lifetime' }
const safeFacts = {
  expectedWindow,
  currentWindow: { ...expectedWindow },
  targetProtected: false,
  sensitiveInput: false,
} satisfies PointPasteFacts

test('contract 1.1 adds independent Point IPC on v2 and preserves single-target previews', () => {
  expect(legacy.SKYBERGA_CONTRACT_VERSION).toBe('1.1')
  expect(SKYBERGA_VERSION).toBe(2)
  expect(SKYBERGA_POINT_IPC).toEqual({
    pins: 'skyberga:v2:point:pins',
    reply: 'skyberga:v2:point:reply',
  })
  expect(Object.isFrozen(SKYBERGA_POINT_IPC)).toBe(true)
  expect(createPointFixtures(32).answered.pointReply.createdAt).toBe(32)
  for (const s of Object.values(pointFixtures)) {
    expect(isSessionSnapshot(JSON.parse(JSON.stringify(s)))).toBe(true)
    expect(isCommandReply({ ok: true, snapshot: s })).toBe(true)
  }
  const single = fixtures.confirming_crop
  expect('pins' in single).toBe(false)
  const confirm = {
    ...pointScope,
    type: 'confirmPointingCrop',
    selectionId: single.selection.selectionId,
    confirmed: true,
  }
  expect(confirmsCurrentCrop(single, confirm, FIXTURE_NOW)).toBe(true)
  expect(confirmsCurrentCrop(pointFixtures.preview, confirm, FIXTURE_NOW)).toBe(true)
})

test('pins use five distinct slots and ids, including after removal', () => {
  expect(SKYBERGA_MAX_PINS).toBe(5)
  const five = Array.from({ length: 5 }, (_, i) => ({ ...axPin, pinId: 'pin-' + i, index: i + 1 }))
  expect(isPointPins([])).toBe(true)
  expect(isPointPins(five)).toBe(true)
  expect(isPointPins(five.slice(1))).toBe(true)
  for (const invalid of [
    [...five, { ...axPin, index: 6 }],
    [axPin, { ...regionPin, index: 1 }],
    [axPin, { ...regionPin, pinId: axPin.pinId }],
    Array(2),
    Object.assign([axPin], { extra: true }),
    null,
  ]) {
    expect(isPointPins(invalid)).toBe(false)
    expect(isSessionSnapshot({ ...dragging, pins: invalid })).toBe(false)
  }
})

test('pins carry display data and local crop references only', () => {
  expect(isPointPin(axPin)).toBe(true)
  expect(isCropRef(regionPin.cropRef)).toBe(true)
  expect(isPointPin({ ...axPin, bounds: { ...axPin.bounds, width: 1 } })).toBe(true)
  for (const patch of [
    { index: 0 },
    { index: 1.5 },
    { index: 6 },
    { index: '1' },
    { kind: 'window' },
    { appName: ' ' },
    { pinId: '' },
    { capturedAt: -1 },
    { elementLabel: 123 },
    { cropRef: 'file:///tmp/image' },
    { cropRef: undefined },
    { token: 'private' },
    { bytes: [1] },
    { surfaceIdentity: 'private' },
  ])
    expect(isPointPin({ ...axPin, ...patch })).toBe(false)
})

test('free regions require both sides to span at least 16 logical points', () => {
  const box = { x: -100, y: 0, width: 16, height: 16 }
  expect(isBounds(box)).toBe(true)
  expect(isPointRegion(box)).toBe(true)
  for (const patch of [
    { width: 15.99 },
    { height: 15 },
    { x: NaN },
    { y: Infinity },
    { width: 0 },
    { scale: 2 },
  ]) {
    const bounds = { ...box, ...patch }
    expect(isPointRegion(bounds)).toBe(false)
    expect(isPointPin({ ...regionPin, bounds })).toBe(false)
    expect(isPointPinCommand({ ...pointScope, type: 'addRegionPin', bounds })).toBe(false)
    expect(isSessionSnapshot({ ...dragging, dragRegion: bounds })).toBe(false)
  }
})

test('point fields remain optional, closed and transient', () => {
  expect(
    isSessionSnapshot({ ...fixtures.idle, pins: [], pointReply: null, dragRegion: null }),
  ).toBe(true)
  expect(isSessionSnapshot({ ...fixtures.idle, dragRegion: dragging.dragRegion })).toBe(false)
  const { stopped } = fixtures
  expect(isSessionSnapshot({ ...stopped, summary: { ...stopped.summary, pins: [] } })).toBe(false)
  expect(isSessionSnapshot({ ...stopped, pins: dragging.pins })).toBe(false)
  expect(isSessionSnapshot({ ...fixtures.stopped, pointReply: answered.pointReply })).toBe(false)
  for (const patch of [
    { pins: undefined },
    { dragRegion: undefined },
    { pointReply: undefined },
    { pinId: 'p' },
    { axToken: 'x' },
  ])
    expect(isSessionSnapshot({ ...dragging, ...patch })).toBe(false)
})

test('scoped pin commands leave AX, pin metadata and the legacy command channel to main', () => {
  const commands = [
    { ...pointScope, type: 'addAxPin' },
    { ...pointScope, type: 'addRegionPin', bounds: regionPin.bounds },
    { ...pointScope, type: 'removePin', pinId: axPin.pinId },
    { ...pointScope, type: 'clearPins' },
  ] satisfies PointPinCommand[]
  for (const command of commands) {
    expect(isPointPinCommand(command)).toBe(true)
    expect(isSessionCommand(command)).toBe(false)
    expect(isPointPinCommand({ ...command, generation: -1 })).toBe(false)
    expect(isPointPinCommand({ ...command, token: 'private' })).toBe(false)
  }
  expect(isPointPinCommand({ ...pointScope, type: 'addAxPin', bounds: axPin.bounds })).toBe(false)
  expect(isPointPinCommand({ ...pointScope, type: 'removePin' })).toBe(false)
  expect(isPointPinResult({ ok: true, snapshot: dragging })).toBe(true)
  for (const error of ['pin_limit', 'pin_not_found', 'stale_generation'])
    expect(isPointPinResult({ ok: false, error })).toBe(true)
  expect(isPointPinResult({ ok: false, error: 'pin_limit', snapshot: dragging })).toBe(false)
})

test('reply availability and typed reasons cannot contradict each other', () => {
  const reply = answered.pointReply
  expect(isPointReply(reply)).toBe(true)
  expect(isPointReply({ ...reply, canPasteToTarget: false })).toBe(true)
  expect(isPointReply(blocked.pointReply)).toBe(true)
  for (const patch of [
    { text: ' ' },
    { createdAt: NaN },
    { id: '' },
    { canPasteToTarget: 1 },
    { pasteBlockedReason: 'window_changed' },
    { canPasteToTarget: false, pasteBlockedReason: 'other' },
    { expectedWindow },
  ]) {
    const pointReply = { ...reply, ...patch }
    expect(isPointReply(pointReply)).toBe(false)
    expect(isSessionSnapshot({ ...answered, pointReply })).toBe(false)
  }
})

test('reply commands and results bind all three actions to the reply, with no supplied text or target', () => {
  for (const action of ['copy', 'paste_to_target', 'open_conversation'] as const) {
    const command = { ...paste, action }
    const result = { ...command, ok: true } satisfies PointReplyResult
    expect(isPointReplyAction(action)).toBe(true)
    expect(isPointReplyCommand(command)).toBe(true)
    expect(isSessionCommand(command)).toBe(false)
    expect(isPointReplyCommand({ ...command, text: 'replacement' })).toBe(false)
    expect(isPointReplyCommand({ ...command, targetProtected: false })).toBe(false)
    expect(isPointReplyResult(result)).toBe(true)
    expect(isPointReplyResult({ ...result, reason: 'comm_error' })).toBe(false)
    expect(isPointReplyResult({ ...command, ok: false, reason: 'comm_error' })).toBe(true)
    expect(isPointReplyResult({ ...command, ok: false, reason: 'window_changed' })).toBe(
      action === 'paste_to_target',
    )
  }
  expect(isPointReplyCommand({ ...paste, action: 'other' })).toBe(false)
  expect(isPointReplyCommand({ ...paste, replyId: '' })).toBe(false)
  expect(isPointReplyResult({ ...paste, ok: false, reason: 'unknown' })).toBe(false)
})

test('paste requires a live matching reply and explicit availability', () => {
  expect(checkPointPaste(answered, paste, safeFacts)).toEqual({ allowed: true })
  const disabled = { ...answered, pointReply: { ...answered.pointReply, canPasteToTarget: false } }
  for (const [snap, cmd, reason] of [
    [answered, { ...paste, action: 'copy' }, 'invalid_command'],
    [answered, { ...paste, generation: 0 }, 'stale_generation'],
    [answered, { ...paste, sessionId: 'other' }, 'stale_generation'],
    [answered, { ...paste, replyId: 'old' }, 'stale_reply'],
    [fixtures.idle, paste, 'stale_reply'],
    [disabled, paste, 'paste_not_allowed'],
    [blocked, paste, 'window_changed'],
  ] as const)
    expect(checkPointPaste(snap, cmd, safeFacts)).toEqual({ allowed: false, reason })
})

test('only fresh main-process facts can allow paste, even with an enabled snapshot', () => {
  expect(isPointPasteFacts(safeFacts)).toBe(true)
  for (const [facts, reason] of [
    [null, 'target_unavailable'],
    [{}, 'target_unavailable'],
    [{ ...safeFacts, sensitiveInput: undefined }, 'target_unavailable'],
    [{ ...safeFacts, targetProtected: 0 }, 'target_unavailable'],
    [{ ...safeFacts, currentWindow: null }, 'target_unavailable'],
    [{ ...safeFacts, targetProtected: true }, 'target_protected'],
    [{ ...safeFacts, sensitiveInput: true }, 'sensitive_input'],
    ...[{ appPid: 88 }, { windowId: 3 }, { surfaceIdentity: 'replacement' }].map(
      (patch) =>
        [
          { ...safeFacts, currentWindow: { ...expectedWindow, ...patch } },
          'window_changed',
        ] as const,
    ),
  ] as const) {
    expect(isPointPasteBlockedReason(reason)).toBe(true)
    expect(checkPointPaste(answered, paste, facts)).toEqual({ allowed: false, reason })
    expect(isPointReplyResult({ ...paste, ok: false, reason })).toBe(true)
  }
})

const background = { ...intent, grant: { ...grant, mode: 'background' } } satisfies ActionIntent

test('1.2 keeps show as the only start mode and requires explicit write permission', () => {
  expect(DEFAULT_MODE).toBe('show')
  expect(SKYBERGA_MODES).toEqual(['show', 'background', 'act'])
  for (const mode of SKYBERGA_MODES) {
    expect(isSessionMode(mode)).toBe(true)
    expect(isExecutionMode(mode)).toBe(mode !== 'show')
    expect(isSessionCommand({ ...scope, type: 'setMode', mode })).toBe(true)
    expect(isSessionCommand({ type: 'start', conversationId: 'chat', mode })).toBe(false)
    for (const flag of [false, null, undefined, 1, 'true'])
      expect(allowsSessionMode(mode, flag)).toBe(mode === 'show')
    expect(allowsSessionMode(mode, true)).toBe(true)
  }
  for (const mode of ['Background', 'live', null, 1]) {
    expect(isSessionMode(mode)).toBe(false)
    expect(allowsSessionMode(mode, true)).toBe(false)
  }
})

test('write grants never cross mode, identity or generation boundaries', () => {
  expect(isSkybergaGrant(background.grant)).toBe(true)
  expect(isActionIntent(background)).toBe(true)
  expect(hasExecutionGrant(grant, grant, true)).toBe(true)
  expect(hasExecutionGrant(background.grant, background.grant, true)).toBe(true)
  for (const change of [
    { mode: 'show' },
    { mode: 'act' },
    { userId: 'other' },
    { deviceId: 'other' },
    { conversationId: 'other' },
    { sessionId: 'other' },
    { generation: 4 },
    { allowAct: true },
  ]) {
    const other = { ...background.grant, ...change }
    expect(hasExecutionGrant(background.grant, other, true)).toBe(false)
    expect(hasExecutionGrant(other, background.grant, true)).toBe(false)
  }
  expect(hasExecutionGrant(grant, grant, false)).toBe(false)
  expect(hasExecutionGrant(background.grant, background.grant, 'true')).toBe(false)
  const read = { ...grant, mode: 'show' }
  expect(hasExecutionGrant(read, read, true)).toBe(false)
  expect(
    isActionIntent({
      ...web,
      grant: background.grant,
      browser: { ...browser, mutation_allowed: false },
    }),
  ).toBe(false)
})

test('background approvals bind the exact grant through reobservation', () => {
  for (const next of [grant, background.grant]) {
    const { slot, response } = setup(background)
    expect(slot.respond(response)).toBe('reobserve')
    expect(slot.consume(response.ticketId, { ...fresh, grant: next })).toBe(
      next === grant ? 'approval_invalid' : 'approved',
    )
  }
})

test('1.2 fixtures survive JSON, retain deadlines and never alter 1.1 defaults', () => {
  const copy = JSON.parse(JSON.stringify(createV12Fixtures(51))) as typeof v12Fixtures
  for (const snapshot of Object.values(copy.snapshots))
    expect(isSessionSnapshot(snapshot)).toBe(true)
  expect(copy.snapshots.background_approval.approval.expiresAt).toBe(51 + APPROVAL_TTL_MS)
  for (const r of Object.values(copy.results)) expect(isActionResult(r)).toBe(true)
  for (const keys of Object.values(copy.keys)) expect(isJevKeyStatus(keys)).toBe(true)
  expect(isSessionSnapshot({ ...copy.snapshots.background_approval, mode: 'show' })).toBe(false)
  expect(isSessionSnapshot({ ...copy.snapshots.openrouter, jevSource: 'byok' })).toBe(false)
  expect(
    isSessionSnapshot({ ...copy.snapshots.openrouter, state: 'error', error: 'byok_unavailable' }),
  ).toBe(false)
})

test('each Jev origin accepts exactly its own model and consent', () => {
  expect(JEV_SOURCES).toEqual(['cloud', 'byok', 'openrouter'])
  expect(isJevSource('auto')).toBe(false)
  expect(isJevModel('jev-latest')).toBe(false)
  for (const source of JEV_SOURCES) {
    const model = { openrouter: 'typesafe/jev-1.14', byok: 'jev-1.16.0', cloud: 'jev-1.14.0' }[
      source
    ]
    expect(JEV_MODELS[source]).toBe(model)
    expect(isJevSource(source)).toBe(true)
    expect(isSessionCommand({ ...scope, type: 'configureDecision', source, consent: true })).toBe(
      true,
    )
    const decision = { source, model, availability: 'available', consent: true }
    expect(isDecisionConfig(decision)).toBe(true)
    if (!isDecisionConfig(decision)) throw new Error('Invalid config')
    const answer = { ...result, source, model }
    expect(decisionRisk('allow', decision, pending, answer)).toBe('allow')
    expect(decisionRisk('approval', decision, pending, answer)).toBe('approval')
    expect(decisionRisk('allow', { ...decision, consent: false }, pending, answer)).toBe('deny')
    for (const other of JEV_SOURCES) {
      const candidate = { ...answer, source: other, model: JEV_MODELS[other] }
      expect(decisionRisk('allow', decision, pending, candidate)).toBe(
        source === other ? 'allow' : 'deny',
      )
    }
    for (const name of ['typesafe/jev-1.14', 'jev-1.14.0', 'jev-1.16.0', 'auto', null]) {
      expect(isJevModelFor(source, name)).toBe(model === name)
      expect(isDecisionConfig({ ...decision, model: name })).toBe(model === name)
      expect(isDecisionResult({ ...answer, model: name })).toBe(model === name)
    }
    expect(isDecisionConfig({ ...decision, availability: 'missing_key' })).toBe(source !== 'cloud')
    expect(isDecisionConfig({ ...decision, availability: 'budget_exhausted' })).toBe(
      source === 'cloud',
    )
    expect(isDecisionConfig({ ...decision, apiKey: 'private' })).toBe(false)
  }
})

test('key prompt accepts only an omitted source or one explicit Keychain destination', () => {
  expect(keyPromptSource([])).toBe('byok')
  for (const source of ['byok', 'openrouter'] as const) {
    expect(isJevKeySource(source)).toBe(true)
    expect(keyPromptSource([source])).toBe(source)
  }
  for (const args of [
    null,
    {},
    'byok',
    [undefined],
    ['cloud'],
    ['openrouter', 'extra'],
    [{ key: 'private' }],
    Object.assign([], { key: 'private' }),
  ]) {
    expect(isKeyPromptArgs(args)).toBe(false)
    expect(keyPromptSource(args)).toBeNull()
  }
  const { keys } = v12Fixtures
  expect(hasJevKey(keys.legacy, 'byok')).toBe(true)
  expect(hasJevKey(keys.legacy, 'openrouter')).toBe(false)
  expect(hasJevKey(keys.openrouter, 'byok')).toBe(false)
  expect(hasJevKey(keys.openrouter, 'openrouter')).toBe(true)
  for (const patch of [{ openrouterKeySaved: 1 }, { apiKey: 'private' }, { suffix: '1234' }])
    expect(isJevKeyStatus({ ...keys.legacy, ...patch })).toBe(false)
})

test('execution evidence carries only closed observations, never raw values', () => {
  expect(ACTION_VIAS).toEqual([
    'ax-press',
    'ax-focus',
    'ax-insert',
    'ax-value',
    'ax-confirm',
    'pid-events',
    'hid-events',
    'paste-protected',
  ])
  for (const via of ACTION_VIAS) {
    expect(isActionVia(via)).toBe(true)
    expect(allowsActionVia('show', via)).toBe(false)
    expect(allowsActionVia('background', via)).toBe(
      !['hid-events', 'paste-protected'].includes(via),
    )
    expect(allowsActionVia('act', via)).toBe(true)
  }
  for (const summary of OBSERVED_SUMMARIES) expect(isObservedSummary(summary)).toBe(true)
  expect(isActionEvidence({})).toBe(true)
  for (const patch of [
    { verified: 1 },
    { via: 'raw' },
    { observedSummary: 'value_changed\n' },
    { observedSummary: 'person@example.org' },
    { observedSummary: 'x'.repeat(2048) },
    { AXValue: 'secret' },
    { observed: 'raw' },
  ]) {
    expect(isActionEvidence(patch)).toBe(false)
    expect(isActionResult({ ...v12Fixtures.results.verified, ...patch })).toBe(false)
    expect(isSessionSnapshot({ ...v12Fixtures.snapshots.background_verified, ...patch })).toBe(
      false,
    )
  }
})

test('execution evidence cannot contradict verification, uncertainty, route or request', () => {
  const { verified, uncertain } = v12Fixtures.results
  expect(isActionResult({ ...verified, verified: false })).toBe(false)
  expect(isActionResult({ ...verified, observedSummary: 'no_change' })).toBe(false)
  const { verified: _, ...withoutFlag } = verified
  expect(isActionResult({ ...withoutFlag, observedSummary: 'unconfirmed' })).toBe(false)
  expect(isActionResult({ ...uncertain, verified: true })).toBe(false)
  expect(
    isActionResult({ ...uncertain, verification: 'not_dispatched', uncertainExecution: false }),
  ).toBe(false)
  expect(isSessionSnapshot({ ...v12Fixtures.snapshots.background, via: 'hid-events' })).toBe(false)
  expect(isSessionSnapshot({ ...fixtures.idle, via: 'ax-focus' })).toBe(false)
  const answer = {
    ...verified,
    ...scope,
    requestId: intent.requestId,
    action: intent.action,
    via: 'ax-insert',
  }
  expect(isActionResultFor(background, answer)).toBe(true)
  expect(isActionResultFor(background, { ...answer, generation: 4 })).toBe(false)
  expect(isActionResultFor(background, { ...answer, via: 'hid-events' })).toBe(false)
  expect(isActionResultFor(intent, { ...answer, via: 'hid-events' })).toBe(true)
})

test('1.1 consumers cannot accidentally send OpenRouter requests to TypeSafe or run background as act', () => {
  expect(SKYBERGA_CONTRACT_VERSION).toBe('1.2')
  expect(legacy.isJevSource('openrouter')).toBe(false)
  expect(legacy.isDecisionConfig(v12Fixtures.snapshots.openrouter.decision)).toBe(false)
  expect(legacy.isSessionSnapshot(v12Fixtures.snapshots.background)).toBe(false)
  expect(legacy.isActionIntent(background)).toBe(false)
  expect(legacy.isSessionCommand({ ...scope, type: 'setMode', mode: 'background' })).toBe(false)
  expect(
    legacy.isSessionCommand({
      ...scope,
      type: 'configureDecision',
      source: 'openrouter',
      consent: true,
    }),
  ).toBe(false)
  for (const snapshot of Object.values(fixtures))
    expect(legacy.isSessionSnapshot(snapshot)).toBe(true)
})
