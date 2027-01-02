import type { LiveConfig, LiveSnapshot, LiveCommand, LiveToolRequest } from './v1.4.ts'
import type { LiveToolRequestV15, NormalizedInkRequest } from './v1.5.ts'
import * as v13 from './v1.3.ts'
import {
  APPROVAL_TTL_MS,
  DEFAULT_MODE,
  JEV_MODELS,
  type ActionResult,
  type JevKeyStatus,
  type CommandReply,
  type OverlayTarget,
  type PointPin,
  type PointReply,
  type SessionSnapshot,
} from './v1.2.ts'

export const FIXTURE_NOW = 1_800_000_000_000

// Use a fixed clock in visual tests, or pass Date.now() when mounting a live demo.
export function createSkybergaFixtures(now = FIXTURE_NOW) {
  const base = {
    sessionId: 'session-demo',
    generation: 3,
    revision: 1,
    mode: DEFAULT_MODE,
    jevSource: 'cloud',
    decision: { source: 'cloud', availability: 'available', consent: true },
    activity: 'none',
    pauseReason: null,
    approval: null,
    selection: null,
    overlay: null,
    error: null,
  } as const
  const overlay: OverlayTarget = {
    appName: 'Safari',
    redactedWindowTitle: 'Revisar pedido',
    displayId: 'display-1',
    windowId: 72,
    appPid: 321,
    scale: 2,
    snapshotId: 'snapshot-1',
    bounds: { x: 820, y: 482, width: 124, height: 36 },
    semantic: {
      role: 'AXButton',
      redactedLabel: 'Enviar',
      hierarchy: ['AXWindow', 'AXGroup'],
      relativeBounds: { x: 640, y: 382, width: 124, height: 36 },
    },
  }
  const paused = { ...base, state: 'paused_human', canResume: true } as const
  const error = { ...base, state: 'error' } as const
  return {
    idle: { ...base, state: 'idle' },
    pointing: { ...base, state: 'pointing', activity: 'selecting' },
    observing: { ...base, state: 'observing', activity: 'highlighting', overlay },
    acting: {
      ...base,
      state: 'acting',
      mode: 'act',
      activity: 'dispatching',
      action: 'click',
      overlay,
    },
    awaiting_approval: {
      ...base,
      state: 'awaiting_approval',
      mode: 'act',
      activity: 'approval',
      overlay,
      approval: {
        sessionId: base.sessionId,
        generation: base.generation,
        windowId: overlay.windowId,
        appPid: overlay.appPid,
        requestId: 'request-demo',
        ticketId: 'ticket-demo',
        action: 'click',
        decision: 'pending',
        redactedSummary: 'Clique esquerdo em “Enviar”, uma vez, sem modificadores',
        argsHash: 'a'.repeat(64),
        targetHash: 'b'.repeat(64),
        issuedAt: now,
        expiresAt: now + APPROVAL_TTL_MS,
      },
    },
    paused_human: { ...paused, pauseReason: 'takeover' },
    paused_mouse: { ...paused, pauseReason: 'mouse' },
    paused_keyboard: { ...paused, pauseReason: 'keyboard' },
    paused_pointing: { ...paused, pauseReason: 'pointing' },
    approval_declined: { ...paused, mode: 'act', pauseReason: 'approvalDeclined' },
    approval_expired: { ...paused, mode: 'act', pauseReason: 'approvalExpired' },
    tunnel_lost: { ...paused, canResume: false, pauseReason: 'disconnected' },
    stopped: {
      ...base,
      state: 'stopped',
      summary: { shown: 3, completed: 1, approved: 1, cancelled: 1, uncertain: 0 },
    },
    stopped_uncertain: {
      ...base,
      state: 'stopped',
      mode: 'act',
      summary: { shown: 2, completed: 1, approved: 2, cancelled: 0, uncertain: 1 },
    },
    error_409: { ...error, error: 'busy_human' },
    error_403: { ...error, error: 'policy_denied' },
    byok_unavailable: {
      ...error,
      error: 'byok_unavailable',
      jevSource: 'byok',
      decision: { source: 'byok', availability: 'missing_key', consent: true },
    },
    cloud_unavailable: {
      ...error,
      error: 'cloud_unavailable',
      decision: { ...base.decision, availability: 'offline' },
    },
    budget_exhausted: {
      ...error,
      error: 'budget_exhausted',
      decision: { ...base.decision, availability: 'budget_exhausted' },
    },
    comm_error: { ...error, error: 'comm_error' },
    forbidden_surface: { ...error, error: 'forbidden_surface' },
    confirming_crop: {
      ...base,
      state: 'confirming_crop',
      activity: 'preview',
      selection: {
        selectionId: 'selection-demo',
        recipientName: 'Mike',
        redactionCount: 3,
        createdAt: now,
        displayId: overlay.displayId,
        windowId: overlay.windowId,
        appPid: overlay.appPid,
        scale: overlay.scale,
        bounds: overlay.bounds,
        ax: overlay.semantic,
        cropPreviewRef: 'crop-demo',
        confirmation: 'pending',
      },
    },
    secure_input: { ...paused, canResume: false, pauseReason: 'secureInput' },
    tap_lost: { ...paused, canResume: false, pauseReason: 'tapLost' },
    byok_ready: {
      ...base,
      state: 'idle',
      jevSource: 'byok',
      decision: { source: 'byok', availability: 'available', consent: true },
    },
    consent_required: {
      ...error,
      error: 'consent_required',
      decision: { ...base.decision, consent: false },
    },
  } satisfies Record<string, SessionSnapshot>
}
export const skybergaFixtures = createSkybergaFixtures()
export const busySessionReply = { ok: false, error: 'busy_session' } satisfies CommandReply

// Keep the exhaustive Wave B fixture catalogue stable for existing HUD consumers.
export function createPointFixtures(now = FIXTURE_NOW) {
  const { pointing, confirming_crop, paused_pointing } = createSkybergaFixtures(now)
  const pins = [
    {
      pinId: 'pin-send',
      index: 1,
      kind: 'ax',
      bounds: confirming_crop.selection.bounds,
      appName: 'Safari',
      elementLabel: 'Enviar',
      capturedAt: now,
    },
    {
      pinId: 'pin-area',
      index: 2,
      kind: 'region',
      bounds: { x: -180, y: 120, width: 140, height: 90 },
      appName: 'Safari',
      elementLabel: 'Região',
      cropRef: 'crop-area',
      capturedAt: now,
    },
  ] as const satisfies readonly PointPin[]
  const pointReply = {
    id: 'reply-send',
    text: 'Confira o pedido antes de enviar.',
    createdAt: now,
    canPasteToTarget: true,
  } satisfies PointReply
  return {
    dragging: { ...pointing, pins, dragRegion: { x: 190, y: 324, width: 96, height: 72 } },
    preview: { ...confirming_crop, pins, dragRegion: null },
    answered: { ...paused_pointing, pointReply },
    blocked: {
      ...paused_pointing,
      pointReply: {
        ...pointReply,
        canPasteToTarget: false,
        pasteBlockedReason: 'window_changed',
      },
    },
  } satisfies Record<string, SessionSnapshot>
}
export const pointFixtures = createPointFixtures()

/** Separate catalogue so existing exhaustive views keep the same keys. */
export function createV12Fixtures(now = FIXTURE_NOW) {
  const { acting, awaiting_approval, idle } = createSkybergaFixtures(now)
  const background = {
    ...acting,
    mode: 'background',
    activity: 'verifying',
    via: 'ax-press',
  } as const
  const verified = { verified: true, via: 'ax-press', observedSummary: 'state_changed' } as const
  const openrouter = {
    ...idle,
    jevSource: 'openrouter',
    decision: {
      source: 'openrouter',
      model: JEV_MODELS.openrouter,
      consent: true,
      availability: 'available',
    },
  } as const
  const result = {
    sessionId: acting.sessionId,
    generation: acting.generation,
    requestId: 'request-demo',
    action: acting.action,
  }
  return {
    snapshots: {
      background,
      background_approval: { ...awaiting_approval, mode: 'background' },
      background_verified: { ...idle, mode: 'background', revision: 2, ...verified },
      openrouter,
      openrouter_missing: {
        ...openrouter,
        decision: { ...openrouter.decision, availability: 'missing_key' },
      },
    } satisfies Record<string, SessionSnapshot>,
    results: {
      verified: {
        ...result,
        status: 'completed',
        verification: 'verified',
        uncertainExecution: false,
        ...verified,
      },
      uncertain: {
        ...result,
        status: 'failed',
        error: 'verification_failed',
        verification: 'unknown',
        uncertainExecution: true,
        verified: false,
        via: 'pid-events',
        observedSummary: 'unconfirmed',
      },
    } satisfies Record<string, ActionResult>,
    keys: {
      legacy: { keySaved: true },
      openrouter: { keySaved: false, openrouterKeySaved: true },
    } satisfies Record<string, JevKeyStatus>,
  }
}
export const v12Fixtures = createV12Fixtures()

/** Discovery is independent of a provider selection. No fixture contains a credential. */
export function createV13Fixtures(now = FIXTURE_NOW) {
  const { idle, confirming_crop } = createSkybergaFixtures(now)
  const gemini = {
    ...idle,
    jevSource: 'gemini',
    decision: {
      source: 'gemini',
      model: v13.JEV_MODELS.gemini,
      consent: true,
      availability: 'available',
    },
  } as const
  const openai = {
    ...idle,
    jevSource: 'openai',
    decision: {
      source: 'openai',
      model: v13.JEV_MODELS.openai,
      consent: true,
      availability: 'available',
    },
  } as const
  const pending = {
    sessionId: idle.sessionId,
    generation: idle.generation,
    requestId: 'request-demo',
  }
  return {
    keys: {
      gemini: { keySaved: false, geminiKeySaved: true },
      gemini_mexerica: { keySaved: false, geminiMexericaKeyAvailable: true },
      antigravity_oauth: { keySaved: false, geminiOAuthOnly: true },
      openai: { keySaved: false, openaiKeySaved: true },
      openai_mexerica: { keySaved: false, openaiMexericaKeyAvailable: true },
      codex_oauth: { keySaved: false, openaiOAuthOnly: true },
    } satisfies Record<string, v13.JevKeyStatus>,
    reuse: {
      gemini: { source: 'gemini', consent: true, reuseMexericaKey: true },
      openai: { source: 'openai', consent: true, reuseMexericaKey: true },
    } satisfies Record<string, v13.MexericaKeyReuse>,
    snapshots: {
      gemini,
      openai,
      gemini_crop: { ...confirming_crop, jevSource: 'gemini', decision: gemini.decision },
      openai_crop: { ...confirming_crop, jevSource: 'openai', decision: openai.decision },
      gemini_missing: {
        ...gemini,
        state: 'error',
        error: 'gemini_missing_key',
        decision: { ...gemini.decision, availability: 'missing_key' },
      },
      openai_missing: {
        ...openai,
        state: 'error',
        error: 'openai_missing_key',
        decision: { ...openai.decision, availability: 'missing_key' },
      },
      gemini_offline: {
        ...gemini,
        state: 'error',
        error: 'gemini_unavailable',
        decision: { ...gemini.decision, availability: 'offline' },
      },
      openai_offline: {
        ...openai,
        state: 'error',
        error: 'openai_unavailable',
        decision: { ...openai.decision, availability: 'offline' },
      },
    } satisfies Record<string, v13.SessionSnapshot>,
    results: {
      gemini: {
        ...pending,
        source: 'gemini',
        model: v13.JEV_MODELS.gemini,
        status: 'decided',
        confidence: 0.97,
        risk: 'approval',
        candidateId: 'candidate-demo',
      },
      openai: {
        ...pending,
        source: 'openai',
        model: v13.JEV_MODELS.openai,
        status: 'decided',
        confidence: 0.97,
        risk: 'approval',
        candidateId: 'candidate-demo',
      },
      gemini_failed: {
        ...pending,
        source: 'gemini',
        model: v13.JEV_MODELS.gemini,
        status: 'error',
        code: 'failed',
      },
      openai_failed: {
        ...pending,
        source: 'openai',
        model: v13.JEV_MODELS.openai,
        status: 'error',
        code: 'failed',
      },
    } satisfies Record<string, v13.DecisionResult>,
  }
}
export const v13Fixtures = createV13Fixtures()

// Independent UI examples. The elapsed time is synthetic, never a native latency measurement.
export function createV14Fixtures(now = FIXTURE_NOW) {
  const scope = { sessionId: 'live-demo', generation: 3 }
  const gemini = {
    provider: 'gemini_live',
    credentialSource: 'cloud',
    voiceEnabled: true,
    videoEnabled: true,
    maxFps: 1,
    bargeInBudgetMs: 50,
  } as const satisfies LiveConfig
  const openai = {
    ...gemini,
    provider: 'openai_realtime',
    credentialSource: 'byok',
  } as const satisfies LiveConfig
  const base = { ...scope, revision: 1, updatedAt: now, config: gemini } as const
  const silent = {
    active: false,
    micLive: false,
    screenLive: false,
    speaking: false,
    pausedReason: null,
    provider: gemini.provider,
  } as const
  const listening = {
    ...silent,
    state: 'live_listening',
    active: true,
    micLive: true,
    screenLive: true,
    framesSent: 1,
  } as const
  const paused = { ...base, generation: scope.generation + 1, revision: 4 } as const
  const snapshots = {
    off: { ...base, config: null, broadcast: { ...silent, provider: null, state: 'live_off' } },
    connecting: { ...base, broadcast: { ...silent, state: 'live_connecting' } },
    listening: { ...base, revision: 2, broadcast: listening },
    speaking: {
      ...base,
      revision: 3,
      broadcast: { ...listening, state: 'live_speaking', speaking: true },
    },
    openai: {
      ...base,
      sessionId: 'openai-demo',
      config: openai,
      broadcast: { ...listening, provider: openai.provider },
    },
    protected_app: {
      ...paused,
      broadcast: { ...silent, state: 'live_paused', pausedReason: 'protected_app' },
    },
    secure_input: {
      ...paused,
      broadcast: { ...silent, state: 'live_paused', pausedReason: 'secure_input' },
    },
    barge_in: {
      ...paused,
      updatedAt: now + 32,
      broadcast: {
        ...silent,
        state: 'live_paused',
        pausedReason: 'user_interrupted',
        lastBargeInMs: 32,
      },
    },
  } satisfies Record<string, LiveSnapshot>
  const commands = {
    start: { ...scope, type: 'startLive', config: gemini },
    stop: { ...scope, type: 'stopLive' },
    mute: { ...scope, type: 'muteMic' },
    unmute: { ...scope, type: 'unmuteMic' },
    interrupt: { ...scope, type: 'bargeIn', cause: 'escape' },
  } satisfies Record<string, LiveCommand>
  const approval = {
    ...scope,
    provider: gemini.provider,
    credentialSource: gemini.credentialSource,
    requestId: 'live-request-demo',
    tool: 'background',
    inputRef: 'input-demo',
  } satisfies LiveToolRequest
  return { configs: { gemini, openai }, snapshots, commands, approval }
}
export const v14Fixtures = createV14Fixtures()

export function createV15Fixtures() {
  const inkRequest: NormalizedInkRequest = {
    frameId: 'frame-demo',
    frameSize: { width: 1280, height: 800 },
    ops: [
      {
        op: 'arrow',
        id: 'save-arrow',
        x1: 120,
        y1: 140,
        x2: 280,
        y2: 220,
        label: 'Save here',
        color: 'orange',
        keep: true,
      },
      {
        op: 'card',
        id: 'save-card',
        target: '#practice-save',
        text: 'Click Save to persist your change.',
        icon: 'info.circle',
      },
    ],
  }
  const drawToolRequest: LiveToolRequestV15 = {
    sessionId: 'live-demo',
    generation: 3,
    provider: 'gemini_live',
    credentialSource: 'cloud',
    requestId: 'live-draw-demo',
    tool: 'draw',
    inputRef: 'ink-input-demo',
  }

  return { inkRequest, drawToolRequest }
}
export const v15Fixtures = createV15Fixtures()
