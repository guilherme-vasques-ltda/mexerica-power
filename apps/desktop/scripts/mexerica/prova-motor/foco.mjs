// foco.ts
import { execFile, spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, globalShortcut, ipcMain, protocol, session as sessions } from "electron";

// ../../cand3/apps/desktop/electron/main/mexerica/skyberga/hud-window.ts
import { createRequire } from "node:module";
import { isAbsolute } from "node:path";

// ../../cand3/apps/desktop/electron/main/mexerica/skyberga/pointer-forwarding-gate.ts
function createPointerForwardingGate(options) {
  const setTimer = options.setTimer ?? setTimeout;
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer));
  let timer;
  let active = false;
  let forwarding = false;
  let outside = 0;
  function stop() {
    active = false;
    if (timer !== undefined)
      clearTimer(timer);
    timer = undefined;
    outside = 0;
    if (forwarding) {
      forwarding = false;
      options.forward(false);
    }
  }
  function poll() {
    if (!active)
      return;
    const { x, y } = options.cursor();
    const bounds = options.bounds();
    const right = bounds.x + bounds.width;
    const bottom = bounds.y + bounds.height;
    const distance = Math.hypot(Math.max(bounds.x - x, 0, x - right), Math.max(bounds.y - y, 0, y - bottom));
    const enters = x >= bounds.x - 2 && x < right + 2 && y >= bounds.y - 2 && y < bottom + 2;
    const inside = x >= bounds.x && x < right && y >= bounds.y && y < bottom;
    if (forwarding) {
      outside = inside ? 0 : outside + 1;
      if (outside === 2) {
        forwarding = false;
        options.forward(false);
      }
    } else if (enters && (inside || outside === 0)) {
      outside = 0;
      forwarding = true;
      options.forward(true);
      if (active)
        options.enter({
          x: Math.round(Math.max(0, Math.min(bounds.width - 1, x - bounds.x))),
          y: Math.round(Math.max(0, Math.min(bounds.height - 1, y - bounds.y)))
        });
    } else if (!enters)
      outside = 0;
    if (!active)
      return;
    timer = setTimer(() => {
      timer = undefined;
      poll();
    }, distance <= 60 ? 50 : distance <= 180 ? 120 : 250);
  }
  return {
    update(visible, clickThrough) {
      if (!visible || !clickThrough)
        return stop();
      if (active)
        return;
      active = true;
      options.forward(false);
      poll();
    },
    stop
  };
}

// ../../cand3/apps/desktop/electron/main/mexerica/skyberga/hud-window.ts
var HUD_URL = "app://./local-runtime/skyberga-hud.html";
function createSkybergaHudWindow(BrowserWindow, options) {
  if (options.document !== HUD_URL && !isAbsolute(options.document) || !isAbsolute(options.preload))
    throw new TypeError("Skyberga HUD needs bundled absolute paths");
  const win = new BrowserWindow({
    type: "panel",
    width: 420,
    height: 190,
    show: false,
    focusable: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    skipTaskbar: true,
    resizable: false,
    fullscreenable: false,
    webPreferences: {
      preload: options.preload,
      partition: options.partition,
      additionalArguments: ["--mexerica-skyberga=hud"],
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false
    }
  });
  let focus = "passive";
  let focusedTicket = null;
  let clickThrough = false;
  const getScreen = () => createRequire(import.meta.url)("electron").screen;
  const cursor = options.cursor ?? (process.platform === "darwin" && process.versions.electron ? () => getScreen().getCursorScreenPoint() : undefined);
  const pointer = cursor && createPointerForwardingGate({
    cursor,
    bounds: () => win.getBounds(),
    forward: (forward) => {
      if (!win.isDestroyed())
        win.setIgnoreMouseEvents(true, { forward });
    },
    enter: ({ x, y }) => {
      if (!win.webContents.isDestroyed())
        win.webContents.sendInputEvent({ type: "mouseMove", x, y });
    }
  });
  function setClickThrough(next) {
    if (win.isDestroyed() || next === clickThrough)
      return;
    pointer?.stop();
    clickThrough = next;
    win.setIgnoreMouseEvents(next, { forward: false });
    pointer?.update(win.isVisible(), next);
    updateInputScope();
  }
  function captureExclusion() {
    if (win.isDestroyed())
      return null;
    const id = Number(/^window:(\d+):/.exec(win.getMediaSourceId())?.[1]);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }
  function updateInputScope() {
    pointer?.update(!win.isDestroyed() && win.isVisible(), clickThrough);
    const windowId = !win.isDestroyed() && win.isVisible() ? captureExclusion() : null;
    options.onInputScope(windowId === null || clickThrough ? null : {
      windowId,
      bounds: win.getBounds(),
      keyboard: focus !== "passive" && win.isFocused()
    });
  }
  function resizeContent(size) {
    if (!size || !Number.isFinite(size.width) || size.width <= 0 || !Number.isFinite(size.height) || size.height <= 0 || win.isDestroyed())
      return;
    const bounds = win.getBounds();
    let area;
    try {
      area = options.workArea?.(bounds) ?? (process.versions.electron ? getScreen().getDisplayMatching(bounds).workArea : undefined);
    } catch {
      return;
    }
    if (!area || ![area.x, area.y, area.width, area.height].every(Number.isFinite))
      return;
    const left = Math.ceil(area.x);
    const top = Math.ceil(area.y);
    const right = Math.floor(area.x + area.width);
    const bottom = Math.floor(area.y + area.height);
    if (!Number.isFinite(right) || !Number.isFinite(bottom) || right <= left || bottom <= top)
      return;
    const maxWidth = Math.min(480, Math.max(1, right - left - 16));
    const maxHeight = Math.max(1, bottom - top - 16);
    const width = Math.min(maxWidth, Math.max(320, Math.ceil(size.width)));
    const height = Math.min(maxHeight, Math.max(120, Math.ceil(size.height)));
    const x = options.anchor ? Math.max(left, right - width - 8) : Math.max(left, Math.min(bounds.x, right - width));
    const y = options.anchor ? Math.max(top, bottom - height - 8) : Math.max(top, Math.min(bounds.y, bottom - height));
    if (x === bounds.x && y === bounds.y && width === bounds.width && height === bounds.height)
      return;
    win.setBounds({ x, y, width, height }, false);
    pointer?.stop();
    updateInputScope();
  }
  win.setContentProtection(true);
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.webContents.on("will-frame-navigate", (event) => event.preventDefault());
  win.webContents.on("will-attach-webview", (event) => event.preventDefault());
  win.on("show", updateInputScope);
  win.on("hide", updateInputScope);
  win.on("move", updateInputScope);
  win.on("resize", updateInputScope);
  win.on("focus", updateInputScope);
  win.on("blur", () => {
    focus = "passive";
    focusedTicket = null;
    if (!win.isDestroyed())
      win.setFocusable(false);
    updateInputScope();
  });
  win.on("closed", () => {
    pointer?.stop();
    options.onInputScope(null);
  });
  function setFocus(next, ticketId) {
    if (win.isDestroyed() || next === "approval" && !ticketId)
      return;
    focus = next;
    focusedTicket = next === "approval" ? ticketId ?? null : null;
    if (next !== "passive")
      setClickThrough(false);
    win.setFocusable(next !== "passive");
    if (next === "passive") {
      if (win.isFocused())
        win.blur();
      win.showInactive();
    } else {
      win.showInactive();
      win.focus();
    }
    updateInputScope();
  }
  if (options.clickThrough)
    setClickThrough(true);
  const ready = options.document === HUD_URL ? win.loadURL(HUD_URL) : win.loadFile(options.document);
  return {
    win,
    ready,
    show: () => setFocus("passive"),
    setFocus,
    setClickThrough,
    resizeContent,
    captureExclusion,
    approvalFocused: (ticketId) => focusedTicket === ticketId && focus === "approval" && !win.isDestroyed() && win.isFocused()
  };
}

// ../../cand3/packages/skyberga/src/schema.ts
function record(shape, optional) {
  const keys = Object.keys(shape);
  return (value) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return false;
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null)
      return false;
    const fields = value;
    const names = Reflect.ownKeys(fields);
    if (!optional && names.length !== keys.length)
      return false;
    if (!keys.every((key) => Object.hasOwn(fields, key) && shape[key](fields[key])))
      return false;
    return !optional || names.every((key) => typeof key === "string" && (Object.hasOwn(shape, key) || Object.hasOwn(optional, key) && optional[key](fields[key])));
  };
}
function union(...guards) {
  return (v) => guards.some((guard) => guard(v));
}
function literal(...values) {
  return (v) => values.some((value) => value === v);
}
function refine(guard, check) {
  return (v) => guard(v) && check(v);
}
var bool = (v) => typeof v === "boolean";
var finite = (v) => typeof v === "number" && Number.isFinite(v);
var positive = refine(finite, (v) => v > 0);
var counter = refine(finite, (v) => Number.isSafeInteger(v) && v >= 0);
var id = (v) => typeof v === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(v);
var label = (v) => typeof v === "string" && v.length <= 512;
var scope = { sessionId: id, generation: counter };

// ../../cand3/packages/skyberga/src/evidence.ts
var ACTION_VIAS = Object.freeze([
  "ax-press",
  "ax-focus",
  "ax-insert",
  "ax-value",
  "ax-confirm",
  "pid-events",
  "hid-events",
  "paste-protected"
]);
var isActionVia = literal(...ACTION_VIAS);
var OBSERVED_SUMMARIES = Object.freeze([
  "focus_changed",
  "value_changed",
  "selection_changed",
  "state_changed",
  "window_changed",
  "content_changed",
  "no_change",
  "unconfirmed"
]);
var isObservedSummary = literal(...OBSERVED_SUMMARIES);
var evidenceFields = Object.freeze({
  verified: bool,
  via: isActionVia,
  observedSummary: isObservedSummary
});
function consistentEvidence(evidence) {
  return evidence.verified !== true || evidence.observedSummary !== "no_change" && evidence.observedSummary !== "unconfirmed";
}
var isActionEvidence = refine(record({}, evidenceFields), consistentEvidence);

// ../../cand3/packages/skyberga/src/actions.ts
var isCuaGateResult = union(record({ kind: literal("allowed") }), record({ kind: literal("busy_human"), status: literal(409) }), record({ kind: literal("policy_denied"), status: literal(403) }), record({ kind: literal("comm_error") }));
var isErrorCode = literal("busy_human", "policy_denied", "comm_error", "invalid_command", "stale_generation", "forbidden_surface", "secure_input", "tap_lost", "byok_unavailable", "cloud_unavailable", "consent_required", "budget_exhausted", "approval_expired", "approval_invalid", "target_changed", "target_ambiguous", "target_not_found", "cancelled", "driver_error", "verification_failed");
var SKYBERGA_MODES = Object.freeze(["show", "background", "act"]);
var isSessionMode = literal(...SKYBERGA_MODES);
var isMode = isSessionMode;
var isExecutionMode = literal("background", "act");
var isSkybergaGrant = record({
  ...scope,
  deviceId: id,
  userId: id,
  conversationId: id,
  mode: isMode
});
var positiveId = refine(counter, (n) => n > 0);
var windowIdentity = { windowId: positiveId, appPid: positiveId };
var isBounds = record({ x: finite, y: finite, width: positive, height: positive });
var geometry = { ...windowIdentity, displayId: id, bounds: isBounds, scale: positive };
var semantic = record({
  role: id,
  redactedLabel: label,
  hierarchy: (v) => Array.isArray(v) && v.length <= 64 && Array.from(v).every(id),
  relativeBounds: isBounds
});
var displayText = refine(label, (text) => text.trim().length > 0);
var isOverlayTarget = record({
  ...geometry,
  snapshotId: id,
  semantic,
  appName: displayText,
  redactedWindowTitle: union(displayText, literal(null))
});
var CROP_TTL_MS = 60000;
var isCropRef = refine(id, (ref) => /^crop-[a-zA-Z0-9_-]+$/.test(ref));
var isPointingSelection = record({
  ...geometry,
  selectionId: id,
  recipientName: displayText,
  redactionCount: counter,
  createdAt: counter,
  ax: union(semantic, literal(null)),
  cropPreviewRef: isCropRef,
  confirmation: literal("pending")
});
var canCapture = record({
  systemForbidden: literal(false),
  userForbidden: literal(false),
  secureInput: literal(false),
  tapActive: literal(true)
});
var webUrl = (v) => {
  if (typeof v !== "string" || v.length > 8192)
    return false;
  try {
    const url = new URL(v);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password && url.href === v;
  } catch {
    return false;
  }
};
function isBrowserStartOrigin(value) {
  if (typeof value !== "string" || value.length > 200 || !value.startsWith("https://"))
    return false;
  try {
    const { origin, hostname, port } = new URL(value);
    const parts = hostname.split(".");
    const suffix = parts.at(-1) ?? "";
    return origin === value && !port && parts.length >= 2 && /^[a-z]{2,63}$/.test(suffix) && !["local", "localhost", "internal"].includes(suffix) && parts.every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part));
  } catch {
    return false;
  }
}
var isBrowserBinding = refine(record({
  target_id: id,
  tab_id: id,
  url: union(webUrl, literal("about:blank")),
  origin: label,
  mutation_allowed: bool,
  profile: union(record({ authenticated: literal(false) }), record({ authenticated: literal(true), authorizationId: id }))
}), (b) => b.url === "about:blank" ? b.mutation_allowed && !b.profile.authenticated && isBrowserStartOrigin(b.origin) : new URL(b.url).origin === b.origin);
var browser = refine(isBrowserBinding, (b) => b.url !== "about:blank");
var isPreparedBrowser = refine(record({
  pid: positiveId,
  windowId: positiveId,
  method: literal("exact"),
  browser: isBrowserBinding,
  target: isOverlayTarget
}), ({ pid, windowId, target, browser: b }) => pid > 1 && pid === target.appPid && windowId === target.windowId && target.semantic.role === "AXWindow" && target.semantic.redactedLabel === "" && target.redactedWindowTitle === null && isBrowserStartOrigin(b.origin) && b.mutation_allowed && !b.profile.authenticated && (b.url === "about:blank" || b.url === b.origin + "/"));
var text = (v) => typeof v === "string" && v.length > 0 && v.length <= 8192;
var noArgs = record({});
var actions = {
  show: noArgs,
  click: record({ button: literal("left", "right") }),
  type_text: record({ text }),
  scroll: record({
    direction: literal("up", "down"),
    amount: refine(counter, (n) => n > 0 && n <= 10)
  }),
  get_browser_state: noArgs,
  browser_click: noArgs,
  browser_type: record({ text }),
  browser_navigate: record({ url: webUrl })
};
var ACTION_ALLOWLIST = Object.freeze(Object.keys(actions));
var isAction = (v) => typeof v === "string" && Object.hasOwn(actions, v);
var intent = { requestId: id, grant: isSkybergaGrant, target: isOverlayTarget };
var native = literal(null);
function actionIntent(name, binding) {
  return record({ ...intent, action: literal(name), args: actions[name], browser: binding });
}
var isActionIntent = refine(union(actionIntent("show", native), actionIntent("click", native), actionIntent("type_text", native), actionIntent("scroll", native), actionIntent("get_browser_state", browser), actionIntent("browser_click", browser), actionIntent("browser_type", browser), refine(actionIntent("browser_navigate", isBrowserBinding), (v) => v.browser.url !== "about:blank" || v.args.url === v.browser.origin + "/" && v.target.semantic.role === "AXWindow")), (v) => v.action === "show" || v.action === "get_browser_state" || isExecutionMode(v.grant.mode) && (!v.browser || v.browser.mutation_allowed));
function allowsActionVia(mode, via) {
  return isExecutionMode(mode) && isActionVia(via) && (mode === "act" || via !== "hid-events" && via !== "paste-protected");
}
function createActionResultGuards(isErrorCode) {
  const result = { ...scope, requestId: id, action: isAction };
  const isActionResult = refine(union(record({
    ...result,
    status: literal("completed"),
    verification: literal("verified"),
    uncertainExecution: literal(false)
  }, evidenceFields), record({
    ...result,
    status: literal("cancelled", "failed"),
    verification: literal("not_dispatched"),
    uncertainExecution: literal(false),
    error: isErrorCode
  }, evidenceFields), record({
    ...result,
    status: literal("cancelled", "failed"),
    verification: literal("unknown", "mismatch"),
    uncertainExecution: literal(true),
    error: isErrorCode
  }, evidenceFields)), (r) => consistentEvidence({
    verified: r.verification === "verified",
    observedSummary: r.observedSummary
  }) && (r.verified === undefined || r.verified === (r.verification === "verified")) && (r.verification !== "not_dispatched" || r.via === undefined && r.observedSummary === undefined) && (r.via === undefined || r.action !== "show" && r.action !== "get_browser_state"));
  function isActionResultFor(intent, value) {
    return isActionIntent(intent) && isActionResult(value) && value.sessionId === intent.grant.sessionId && value.generation === intent.grant.generation && value.requestId === intent.requestId && value.action === intent.action && (value.via === undefined || allowsActionVia(intent.grant.mode, value.via));
  }
  return { isActionResult, isActionResultFor };
}
var { isActionResult, isActionResultFor } = createActionResultGuards(isErrorCode);
var APPROVAL_TTL_MS = 20000;
var hash = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
var isApprovalLock = literal("password", "vault", "payment");
var isApprovalChallenge = refine(record({
  ...scope,
  ...windowIdentity,
  ticketId: id,
  requestId: id,
  action: isAction,
  argsHash: hash,
  targetHash: hash,
  issuedAt: counter,
  expiresAt: counter,
  decision: literal("pending"),
  redactedSummary: displayText
}, { lock: isApprovalLock }), (c) => c.expiresAt - c.issuedAt === APPROVAL_TTL_MS);

// ../../cand3/packages/skyberga/src/decision-checks.ts
function createPromptChecks(isJevKeySource, defaultSource) {
  function isKeyPromptArgs(args) {
    return Array.isArray(args) && Reflect.ownKeys(args).length === args.length + 1 && (args.length === 0 || args.length === 1 && Object.hasOwn(args, 0) && isJevKeySource(args[0]));
  }
  function keyPromptSource(args) {
    return isKeyPromptArgs(args) ? args[0] ?? defaultSource : null;
  }
  return { isKeyPromptArgs, keyPromptSource };
}
var OPENROUTER_DECISION_MODELS = Object.freeze([
  "typesafe/jev-1.14",
  "google/gemini-decision-2"
]);
var isOpenRouterDecisionModel = literal(...OPENROUTER_DECISION_MODELS);
var risk = literal("allow", "approval", "deny");
var confidence = refine(finite, (n) => n >= 0 && n <= 1);
var isCommonDecisionError = literal("unavailable", "consent_required", "budget_exhausted", "timeout", "invalid_response");
function createDecisionChecks(isJevSource, isJevModel, isDecisionConfig, isCode, matches) {
  const context = { ...scope, requestId: id, source: isJevSource };
  const isDecisionResult = refine(union(record({
    ...context,
    status: literal("decided"),
    confidence,
    risk,
    candidateId: union(id, literal(null))
  }, { model: isJevModel }), record({
    ...context,
    status: literal("abstained"),
    confidence,
    reason: literal("low_confidence", "no_match", "ambiguous")
  }, { model: isJevModel }), record({
    ...context,
    status: literal("error"),
    code: isCode
  }, { model: isJevModel })), (result) => matches(result.source, result.model, result.status === "error" ? result.code : undefined));
  function decisionRisk(floor, config, pending, result) {
    if (!risk(floor) || floor === "deny" || !isDecisionConfig(config) || !config.consent || config.availability !== "available" || !isDecisionResult(result) || result.source !== config.source || config.source === "openrouter" && (config.model ?? OPENROUTER_DECISION_MODELS[0]) !== (result.model ?? OPENROUTER_DECISION_MODELS[0]) || result.status !== "decided" || result.sessionId !== pending.sessionId || result.generation !== pending.generation || result.requestId !== pending.requestId || !confidence(pending.minConfidence) || result.confidence < pending.minConfidence || result.risk === "deny")
      return "deny";
    return floor === "approval" || result.risk === "approval" ? "approval" : "allow";
  }
  return { isDecisionResult, decisionRisk };
}

// ../../cand3/packages/skyberga/src/decision.ts
var JEV_SOURCES = Object.freeze(["cloud", "byok", "openrouter"]);
var isJevSource = literal(...JEV_SOURCES);
var JEV_MODELS = Object.freeze({
  cloud: "jev-1.14.0",
  byok: "jev-1.16.0",
  openrouter: OPENROUTER_DECISION_MODELS[0]
});
var isJevModel = literal(JEV_MODELS.cloud, JEV_MODELS.byok, ...OPENROUTER_DECISION_MODELS);
function isJevModelFor(source, model) {
  return source === "openrouter" ? isOpenRouterDecisionModel(model) : isJevSource(source) && model === JEV_MODELS[source];
}
var ownKeyAvailability = literal("available", "offline", "missing_key", "invalid_key");
var isDecisionConfig = union(record({
  source: literal("cloud"),
  consent: bool,
  availability: literal("available", "offline", "budget_exhausted")
}, { model: literal(JEV_MODELS.cloud) }), record({ source: literal("byok"), consent: bool, availability: ownKeyAvailability }, { model: literal(JEV_MODELS.byok) }), record({ source: literal("openrouter"), consent: bool, availability: ownKeyAvailability }, { model: isOpenRouterDecisionModel }));
var isJevKeySource = literal("byok", "openrouter");
var isJevKeyStatus = record({ keySaved: bool }, { openrouterKeySaved: bool });
var { isKeyPromptArgs, keyPromptSource } = createPromptChecks(isJevKeySource, "byok");
var { isDecisionResult, decisionRisk } = createDecisionChecks(isJevSource, isJevModel, isDecisionConfig, isCommonDecisionError, (source, model, code) => (model === undefined || isJevModelFor(source, model)) && (code !== "budget_exhausted" || source === "cloud"));

// ../../cand3/packages/skyberga/src/providers.ts
var JEV_SOURCES2 = Object.freeze([...JEV_SOURCES, "gemini", "openai"]);
var isJevSource2 = literal(...JEV_SOURCES2);
var JEV_MODELS2 = Object.freeze({
  ...JEV_MODELS,
  gemini: "gemini-decision-2",
  openai: "gpt-6-luna"
});
var isJevModel2 = union(isJevModel, literal(JEV_MODELS2.gemini, JEV_MODELS2.openai));
function isJevModelFor2(source, model) {
  return isJevSource(source) ? isJevModelFor(source, model) : isJevSource2(source) && model === JEV_MODELS2[source];
}
var DECISION_PRIMITIVES = Object.freeze({
  gemini: Object.freeze(["noul", "choice"]),
  openai: Object.freeze(["predicate", "choice"])
});
var availability = literal("available", "offline", "missing_key", "invalid_key");
var isDecisionConfig2 = union(isDecisionConfig, record({ source: literal("gemini"), consent: bool, availability }, { model: literal(JEV_MODELS2.gemini) }), record({ source: literal("openai"), consent: bool, availability }, { model: literal(JEV_MODELS2.openai) }));
var isDirectSource = literal("gemini", "openai");
var isJevKeySource2 = union(isJevKeySource, isDirectSource);
var isJevKeyStatus2 = refine(record({ keySaved: bool }, {
  openrouterKeySaved: bool,
  geminiKeySaved: bool,
  openaiKeySaved: bool,
  geminiMexericaKeyAvailable: bool,
  openaiMexericaKeyAvailable: bool,
  geminiOAuthOnly: bool,
  openaiOAuthOnly: bool
}), (s) => !(s.geminiMexericaKeyAvailable && s.geminiOAuthOnly) && !(s.openaiMexericaKeyAvailable && s.openaiOAuthOnly));
var isMexericaKeyReuse = record({
  source: isDirectSource,
  consent: literal(true),
  reuseMexericaKey: literal(true)
});
var { isKeyPromptArgs: isKeyPromptArgs2, keyPromptSource: keyPromptSource2 } = createPromptChecks(isJevKeySource2, "byok");
var isDirectFailure = literal("missing_key", "invalid_key", "failed");
var isDecisionError = union(isCommonDecisionError, isDirectFailure);
var { isDecisionResult: isDecisionResult2, decisionRisk: decisionRisk2 } = createDecisionChecks(isJevSource2, isJevModel2, isDecisionConfig2, isDecisionError, (source, model, code) => (model === undefined || isJevModelFor2(source, model)) && (code !== "budget_exhausted" || source === "cloud") && (!isDirectFailure(code) || isDirectSource(source)));
var DECISION_ERRORS = Object.freeze({
  gemini: Object.freeze({
    missing_key: "gemini_missing_key",
    invalid_key: "gemini_invalid_key",
    unavailable: "gemini_unavailable",
    failed: "gemini_failed"
  }),
  openai: Object.freeze({
    missing_key: "openai_missing_key",
    invalid_key: "openai_invalid_key",
    unavailable: "openai_unavailable",
    failed: "openai_failed"
  })
});
var isGeminiError = literal(...Object.values(DECISION_ERRORS.gemini));
var isOpenAIError = literal(...Object.values(DECISION_ERRORS.openai));
var isErrorCode2 = union(isErrorCode, isGeminiError, isOpenAIError);
function isErrorForSource(source, error) {
  if (!isJevSource2(source) || !isErrorCode2(error))
    return false;
  if (isGeminiError(error))
    return source === "gemini";
  if (isOpenAIError(error))
    return source === "openai";
  if (error === "byok_unavailable")
    return source === "byok";
  if (error === "cloud_unavailable" || error === "budget_exhausted")
    return source === "cloud";
  return true;
}

// ../../cand3/packages/skyberga/src/point.ts
var SKYBERGA_MAX_PINS = 5;
var isPointRegion = refine(isBounds, (b) => b.width >= 16 && b.height >= 16);
var isPointPin = refine(record({
  pinId: id,
  index: literal(1, 2, 3, 4, 5),
  kind: literal("ax", "region"),
  bounds: isBounds,
  appName: refine(label, (name) => name.trim().length > 0),
  elementLabel: label,
  capturedAt: counter
}, { cropRef: isCropRef }), (pin) => pin.kind === "ax" || isPointRegion(pin.bounds));
function isPointPins(value) {
  if (!Array.isArray(value) || value.length > SKYBERGA_MAX_PINS || Reflect.ownKeys(value).length !== value.length + 1)
    return false;
  const ids = new Set;
  const indices = new Set;
  for (const pin of value) {
    if (!isPointPin(pin) || ids.has(pin.pinId) || indices.has(pin.index))
      return false;
    ids.add(pin.pinId);
    indices.add(pin.index);
  }
  return true;
}
var isPointPinCommand = union(record({ ...scope, type: literal("addAxPin") }), record({ ...scope, type: literal("clearPins") }), record({ ...scope, type: literal("addRegionPin"), bounds: isPointRegion }), record({ ...scope, type: literal("removePin"), pinId: id }));
var isPointPasteBlockedReason = literal("target_protected", "window_changed", "sensitive_input", "target_unavailable", "paste_not_allowed");
var reply = {
  id,
  text: (v) => typeof v === "string" && v.trim().length > 0,
  createdAt: counter
};
var isPointReply = union(record({ ...reply, canPasteToTarget: literal(true) }), record({ ...reply, canPasteToTarget: literal(false) }, { pasteBlockedReason: isPointPasteBlockedReason }));
var isPointReplyAction = literal("copy", "paste_to_target", "open_conversation");
var request = { ...scope, replyId: id, action: isPointReplyAction };
var isPointReplyCommand = record(request);
var commonFailure = literal("stale_generation", "stale_reply", "policy_denied", "comm_error");
var isPointReplyResult = union(record({ ...request, ok: literal(true) }), record({ ...request, ok: literal(false), reason: commonFailure }), record({
  ...request,
  action: literal("paste_to_target"),
  ok: literal(false),
  reason: isPointPasteBlockedReason
}));
var positiveId2 = refine(counter, (n) => n > 0);
var windowIdentity2 = record({
  appPid: positiveId2,
  windowId: positiveId2,
  surfaceIdentity: (v) => typeof v === "string" && v.trim().length > 0
});
var isPointPasteFacts = record({
  expectedWindow: windowIdentity2,
  currentWindow: windowIdentity2,
  targetProtected: bool,
  sensitiveInput: bool
});
function pointPasteBlocker(facts) {
  if (!isPointPasteFacts(facts))
    return "target_unavailable";
  if (facts.targetProtected)
    return "target_protected";
  if (facts.sensitiveInput)
    return "sensitive_input";
  const { expectedWindow: expected, currentWindow: current } = facts;
  if (expected.appPid !== current.appPid || expected.windowId !== current.windowId || expected.surfaceIdentity !== current.surfaceIdentity)
    return "window_changed";
  return null;
}
var SKYBERGA_POINT_IPC = Object.freeze({
  pins: "skyberga:v2:point:pins",
  reply: "skyberga:v2:point:reply"
});

// ../../cand3/packages/skyberga/src/session.ts
var isGuardEvent = record({
  ...scope,
  type: literal("takeover", "escape", "secureInput", "tapLost"),
  timestamp: counter,
  source: literal("eventTap", "secureInput", "watchdog")
});
var respondApproval = record({
  ...scope,
  type: literal("respondApproval"),
  ticketId: id,
  decision: literal("approve", "deny")
});
var SKYBERGA_IPC = Object.freeze({
  getSnapshot: "skyberga:v2:getSnapshot",
  command: "skyberga:v2:command",
  snapshot: "skyberga:v2:snapshot"
});
function createSessionGuards(isJevSource, isDecisionConfig, isErrorCode, matchesSource) {
  const isSessionCommand = union(record({ type: literal("start"), conversationId: id }), record({ ...scope, type: literal("stop", "pause", "resume", "beginPointing", "endPointing") }), record({ ...scope, type: literal("setMode"), mode: isMode }), respondApproval, record({ ...scope, type: literal("confirmPointingCrop"), selectionId: id, confirmed: bool }), record({ ...scope, type: literal("configureDecision"), source: isJevSource, consent: bool }));
  const empty = literal(null);
  const common = {
    ...scope,
    revision: counter,
    mode: isMode,
    jevSource: isJevSource,
    decision: isDecisionConfig,
    pauseReason: empty,
    error: empty,
    approval: empty,
    selection: empty,
    overlay: empty
  };
  const sessionRecord = (fields) => record(fields, {
    ...evidenceFields,
    pins: isPointPins,
    dragRegion: union(isPointRegion, empty),
    pointReply: union(isPointReply, empty)
  });
  const snapshot = union(sessionRecord({ ...common, state: literal("idle"), activity: literal("none") }), sessionRecord({
    ...common,
    state: literal("stopped"),
    activity: literal("none"),
    summary: record({
      shown: counter,
      completed: counter,
      approved: counter,
      cancelled: counter,
      uncertain: counter
    })
  }), sessionRecord({ ...common, state: literal("pointing"), activity: literal("selecting") }), sessionRecord({
    ...common,
    state: literal("observing"),
    activity: literal("resolving", "highlighting"),
    overlay: union(isOverlayTarget, empty)
  }), sessionRecord({
    ...common,
    state: literal("acting"),
    mode: isExecutionMode,
    activity: literal("preparing", "dispatching", "verifying"),
    action: isAction,
    overlay: isOverlayTarget
  }), sessionRecord({
    ...common,
    state: literal("awaiting_approval"),
    mode: isExecutionMode,
    activity: literal("approval"),
    approval: isApprovalChallenge,
    overlay: isOverlayTarget
  }), sessionRecord({
    ...common,
    state: literal("paused_human"),
    canResume: bool,
    activity: literal("none"),
    pauseReason: literal("manual", "takeover", "mouse", "keyboard", "pointing", "approvalDeclined", "approvalExpired", "escape", "secureInput", "tapLost", "disconnected", "pointingEnded")
  }), sessionRecord({
    ...common,
    state: literal("confirming_crop"),
    activity: literal("preview"),
    selection: isPointingSelection
  }), sessionRecord({
    ...common,
    state: literal("error"),
    activity: literal("none"),
    error: isErrorCode
  }));
  const isSessionSnapshot = refine(snapshot, (s) => s.jevSource === s.decision.source && consistentEvidence(s) && (s.via === undefined || allowsActionVia(s.mode, s.via)) && (s.mode !== "show" || s.verified === undefined && s.observedSummary === undefined) && (s.dragRegion == null || s.state === "pointing") && (s.state !== "stopped" || !s.pins?.length && !s.pointReply) && (s.error === null || matchesSource(s.jevSource, s.error)) && (s.state !== "awaiting_approval" || s.approval.sessionId === s.sessionId && s.approval.generation === s.generation && s.approval.windowId === s.overlay.windowId && s.approval.appPid === s.overlay.appPid));
  function confirmsCurrentCrop(current, command, now = Date.now()) {
    return current.state === "confirming_crop" && counter(now) && now >= current.selection.createdAt && now - current.selection.createdAt < CROP_TTL_MS && isSessionCommand(command) && command.type === "confirmPointingCrop" && command.confirmed && command.sessionId === current.sessionId && command.generation === current.generation && command.selectionId === current.selection.selectionId;
  }
  const isCommandReply = union(record({ ok: literal(true), snapshot: isSessionSnapshot }), record({ ok: literal(false), error: union(isErrorCode, literal("busy_session")) }));
  const isPointPinResult = union(isCommandReply, record({ ok: literal(false), error: literal("pin_limit", "pin_not_found") }));
  function checkPointPaste(current, command, facts) {
    if (!isPointReplyCommand(command) || command.action !== "paste_to_target")
      return { allowed: false, reason: "invalid_command" };
    if (!isSessionSnapshot(current) || current.sessionId !== command.sessionId || current.generation !== command.generation)
      return { allowed: false, reason: "stale_generation" };
    const reply = current.pointReply;
    if (!reply || reply.id !== command.replyId)
      return { allowed: false, reason: "stale_reply" };
    if (!reply.canPasteToTarget)
      return { allowed: false, reason: reply.pasteBlockedReason ?? "paste_not_allowed" };
    const reason = pointPasteBlocker(facts);
    return reason ? { allowed: false, reason } : { allowed: true };
  }
  return {
    isSessionCommand,
    isSessionSnapshot,
    confirmsCurrentCrop,
    isCommandReply,
    isPointPinResult,
    checkPointPaste
  };
}

// ../../cand3/packages/skyberga/src/v1.3.ts
var { isActionResult: isActionResult2, isActionResultFor: isActionResultFor2 } = createActionResultGuards(isErrorCode2);
var DEFAULT_MODE = "show";
var {
  isSessionCommand,
  isSessionSnapshot,
  confirmsCurrentCrop,
  isCommandReply,
  isPointPinResult,
  checkPointPaste
} = createSessionGuards(isJevSource2, isDecisionConfig2, isErrorCode2, isErrorForSource);

// ../../cand3/apps/desktop/electron/main/mexerica/skyberga/point-reply.ts
function pointReplyFailure({ sessionId, generation, replyId, action }, reason) {
  if (action === "paste_to_target")
    return { sessionId, generation, replyId, action, ok: false, reason };
  return {
    sessionId,
    generation,
    replyId,
    action,
    ok: false,
    reason: reason === "stale_generation" || reason === "stale_reply" || reason === "policy_denied" ? reason : "comm_error"
  };
}

// ../../cand3/apps/desktop/electron/main/mexerica/skyberga/ipc.ts
var refuse = (error) => ({
  ok: false,
  error
});
function frameOf(sender, frame, trusted) {
  if (!trusted || sender.isDestroyed() || !frame || sender.mainFrame !== frame || trusted.url !== frame.url || !frame.url || trusted.active && !trusted.active())
    return null;
  return trusted.owner();
}
function registerSkybergaIpc(ipc, controller, getTrustedFrame) {
  const receivers = new Map;
  function auth(event) {
    const { sender, senderFrame } = event;
    const trusted = getTrustedFrame(sender);
    const owner = frameOf(sender, senderFrame, trusted);
    if (!owner || !senderFrame || !trusted)
      return null;
    if (!receivers.has(sender))
      sender.once("destroyed", () => receivers.delete(sender));
    receivers.set(sender, senderFrame);
    return { owner, trusted };
  }
  ipc.handle(SKYBERGA_IPC.getSnapshot, (event, ...args) => {
    try {
      if (args.length)
        return null;
      const info = auth(event);
      const snapshot = info ? controller.snapshot(info.owner) : null;
      return isSessionSnapshot(snapshot) ? snapshot : null;
    } catch {
      return null;
    }
  });
  ipc.handle(SKYBERGA_IPC.command, async (event, ...args) => {
    try {
      const info = auth(event);
      if (!info)
        return refuse("policy_denied");
      if (args.length !== 1 || !isSessionCommand(args[0]))
        return refuse("invalid_command");
      const command = args[0];
      if (info.trusted.permit && (!await info.trusted.permit(command, info.owner) || !stillAuthorized(event, info.owner)))
        return refuse("policy_denied");
      if (command.type === "respondApproval" && command.decision === "approve" && !info.trusted.approvalFocused(command.ticketId))
        return refuse("policy_denied");
      const reply = await controller.command(info.owner, command);
      const current = frameOf(event.sender, event.senderFrame, getTrustedFrame(event.sender));
      if (!current || current.deviceId !== info.owner.deviceId || current.userId !== info.owner.userId || current.conversationId !== info.owner.conversationId)
        return refuse("policy_denied");
      return isCommandReply(reply) ? reply : refuse("comm_error");
    } catch {
      return refuse("comm_error");
    }
  });
  function stillAuthorized(event, previous) {
    const current = frameOf(event.sender, event.senderFrame, getTrustedFrame(event.sender));
    return !!current && current.deviceId === previous.deviceId && current.userId === previous.userId && current.conversationId === previous.conversationId;
  }
  ipc.handle(SKYBERGA_POINT_IPC.pins, async (event, ...args) => {
    try {
      const info = auth(event);
      if (!info)
        return refuse("policy_denied");
      if (args.length !== 1 || !isPointPinCommand(args[0]))
        return refuse("invalid_command");
      const remainsAuthorized = () => stillAuthorized(event, info.owner);
      const result = await controller.pointPins(info.owner, args[0], remainsAuthorized);
      return !remainsAuthorized() ? refuse("policy_denied") : isPointPinResult(result) ? result : refuse("comm_error");
    } catch {
      return refuse("comm_error");
    }
  });
  ipc.handle(SKYBERGA_POINT_IPC.reply, async (event, ...args) => {
    if (args.length !== 1 || !isPointReplyCommand(args[0]))
      return null;
    const command = args[0];
    try {
      const info = auth(event);
      if (!info)
        return pointReplyFailure(command, "policy_denied");
      const remainsAuthorized = () => stillAuthorized(event, info.owner);
      const result = await controller.pointReply(info.owner, command, remainsAuthorized);
      return !remainsAuthorized() ? pointReplyFailure(command, "policy_denied") : isPointReplyResult(result) ? result : pointReplyFailure(command, "comm_error");
    } catch {
      return pointReplyFailure(command, "comm_error");
    }
  });
  const off = controller.subscribe((snapshot) => {
    if (!isSessionSnapshot(snapshot))
      return;
    for (const [sender, frame] of receivers) {
      try {
        const owner = frameOf(sender, frame, getTrustedFrame(sender));
        if (!owner) {
          receivers.delete(sender);
        } else if (controller.owns(owner)) {
          frame.send(SKYBERGA_IPC.snapshot, snapshot);
        }
      } catch {
        receivers.delete(sender);
      }
    }
  });
  return () => {
    off();
    receivers.clear();
    ipc.removeHandler(SKYBERGA_IPC.getSnapshot);
    ipc.removeHandler(SKYBERGA_IPC.command);
    ipc.removeHandler(SKYBERGA_POINT_IPC.pins);
    ipc.removeHandler(SKYBERGA_POINT_IPC.reply);
  };
}

// ../../cand3/packages/skyberga/src/voice-connection.ts
var VOICE_CONNECTION_PAYER = "personal_openai_api";
var isVoiceConnectionId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
var payment = { offerId: isVoiceConnectionId, payer: literal(VOICE_CONNECTION_PAYER) };
var isVoiceConnectionConsent = record(payment);
var isVoiceConnectionOffer = record({
  ...payment,
  expiresAt: counter,
  maxDurationMs: refine(positive, Number.isSafeInteger)
});
var isVoiceConnectionScope = record(scope);
var isVoiceConnectionAvailability = literal("available", "server_unsupported", "not_connected", "not_authorized", "unavailable");

// ../../cand3/packages/skyberga/src/live.ts
var LIVE_STATES = Object.freeze([
  "live_off",
  "live_connecting",
  "live_listening",
  "live_speaking",
  "live_paused"
]);
var LIVE_PAUSE_REASONS = Object.freeze([
  "protected_app",
  "secure_input",
  "user_interrupted",
  "mic_muted",
  "mic_permission",
  "mic_unavailable",
  "audio_failed",
  "window_lost",
  "screen_permission",
  "provider_disconnected",
  "consent_revoked",
  "cost_cap",
  "usage_unavailable"
]);
var LIVE_PROVIDERS = Object.freeze([
  "gemini_live",
  "openai_realtime",
  "gemini_duplex",
  "openai_live"
]);
var LIVE_BYOK_ONLY = Object.freeze(["gemini_duplex", "openai_live"]);
var LIVE_VOICE_ONLY = Object.freeze(["openai_live"]);
var LIVE_CREDENTIAL_SOURCES = Object.freeze(["cloud", "byok", "voice_connection"]);
var LIVE_BARGE_IN_CAUSES = Object.freeze([
  "voice",
  "escape",
  "pointer",
  "keyboard",
  "manual"
]);
var isLiveState = literal(...LIVE_STATES);
var isLivePauseReason = literal(...LIVE_PAUSE_REASONS);
var isLiveProvider = literal(...LIVE_PROVIDERS);
var isLiveCredentialSource = literal(...LIVE_CREDENTIAL_SOURCES);
var isLiveBargeInCause = literal(...LIVE_BARGE_IN_CAUSES);
var LIVE_MAX_FPS = 1;
var LIVE_BARGE_IN_BUDGET_MS = 50;
var binding = { provider: isLiveProvider, credentialSource: isLiveCredentialSource };
var budget = refine(positive, (n) => n <= LIVE_BARGE_IN_BUDGET_MS);
var isLiveConfig = refine(record({
  ...binding,
  voiceEnabled: bool,
  videoEnabled: bool,
  maxFps: refine(finite, (n) => n >= 0 && n <= LIVE_MAX_FPS)
}, { bargeInBudgetMs: budget }), (c) => (c.voiceEnabled || c.videoEnabled) && (!c.videoEnabled || c.maxFps > 0) && (c.credentialSource === "voice_connection" ? c.provider === "openai_live" && c.voiceEnabled && !c.videoEnabled && c.maxFps === 0 : !LIVE_BYOK_ONLY.includes(c.provider) || c.credentialSource === "byok") && (!LIVE_VOICE_ONLY.includes(c.provider) || !c.videoEnabled) && (c.provider !== "gemini_duplex" || c.voiceEnabled));
var isVoiceConnectionConfig = (value) => isLiveConfig(value) && value.credentialSource === "voice_connection";
var off = literal(false);
var on = literal(true);
var none = literal(null);
var silent = { active: off, micLive: off, screenLive: off, speaking: off };
var metrics = {
  lastBargeInMs: refine(finite, (n) => n >= 0),
  framesSent: counter,
  liveMs: counter,
  spentMicroUsd: counter,
  capMicroUsd: counter
};
var connected = {
  active: on,
  provider: isLiveProvider,
  pausedReason: none,
  micLive: bool,
  screenLive: bool
};
var isLiveBroadcastState = union(record({ ...silent, state: literal("live_off"), pausedReason: none, provider: none }, metrics), record({ ...silent, state: literal("live_connecting"), pausedReason: none, provider: isLiveProvider }, metrics), record({
  ...silent,
  state: literal("live_paused"),
  pausedReason: isLivePauseReason,
  provider: isLiveProvider
}, { ...metrics, comesBack: literal("mic", "screen", "both") }), refine(record({ ...connected, state: literal("live_listening"), speaking: off }, metrics), (s) => s.micLive || s.screenLive), record({ ...connected, state: literal("live_speaking"), speaking: on }, metrics));
var isLiveSnapshot = refine(record({
  ...scope,
  revision: counter,
  updatedAt: counter,
  config: union(isLiveConfig, none),
  broadcast: isLiveBroadcastState
}), ({ config, broadcast: b }) => {
  if (b.state === "live_off")
    return config === null;
  return config !== null && b.provider === config.provider && (!(b.micLive || b.speaking) || config.voiceEnabled) && (!b.screenLive || config.videoEnabled);
});
var LIVE_FRAME_GATE = Object.freeze({ width: 256, height: 160 });
var monotonic = refine(finite, (n) => n >= 0);
var liveAccess = { ...scope, ...binding, capture: canCapture, consent: on };
var audioFacts = record(liveAccess);
var frameFacts = record({
  ...liveAccess,
  changed: on,
  nowMs: monotonic,
  lastSentMs: union(monotonic, none)
});
var isLiveCommand = union(refine(record({ ...scope, type: literal("startLive"), config: isLiveConfig }, { voiceConnectionConsent: isVoiceConnectionConsent }), (command) => isVoiceConnectionConfig(command.config) === !!command.voiceConnectionConsent), record({ ...scope, type: literal("stopLive", "muteMic") }), record({ ...scope, type: literal("unmuteMic") }, { voiceConnectionConsent: isVoiceConnectionConsent }), record({ ...scope, type: literal("bargeIn"), cause: isLiveBargeInCause }));
var LIVE_ERRORS = Object.freeze([
  "gemini_live_missing_key",
  "gemini_live_invalid_key",
  "gemini_live_disconnected",
  "openai_realtime_missing_key",
  "openai_realtime_invalid_key",
  "openai_realtime_disconnected",
  "gemini_duplex_missing_key",
  "gemini_duplex_invalid_key",
  "gemini_duplex_disconnected",
  "openai_live_missing_key",
  "openai_live_invalid_key",
  "openai_live_disconnected",
  "live_mic_permission_denied",
  "live_mic_unavailable",
  "live_audio_failed",
  "live_screen_unavailable",
  "live_protected_app",
  "live_secure_input",
  "live_consent_revoked",
  "live_stale_generation",
  "live_policy_denied",
  "live_comm_error",
  "live_cost_cap",
  "live_usage_unavailable"
]);
var isLiveError = literal(...LIVE_ERRORS);
var LIVE_PAUSE_ERRORS = Object.freeze({
  protected_app: "live_protected_app",
  secure_input: "live_secure_input",
  mic_permission: "live_mic_permission_denied",
  mic_unavailable: "live_mic_unavailable",
  audio_failed: "live_audio_failed",
  consent_revoked: "live_consent_revoked",
  screen_permission: "live_screen_unavailable",
  cost_cap: "live_cost_cap",
  usage_unavailable: "live_usage_unavailable"
});
var isLiveCommandReply = union(record({ ok: on, snapshot: isLiveSnapshot }), record({ ok: off, error: isLiveError }));
var SKYBERGA_LIVE_IPC = Object.freeze({
  getSnapshot: "skyberga:v2:live:getSnapshot",
  prepareVoiceConnection: "skyberga:v2:live:prepareVoiceConnection",
  command: "skyberga:v2:live:command",
  snapshot: "skyberga:v2:live:snapshot"
});

// ../../cand3/packages/skyberga/src/live-tools.ts
var LIVE_TOOLS = Object.freeze(["show", "background", "act", "find", "check"]);
var isLiveTool = literal(...LIVE_TOOLS);
var isLiveToolRequest = record({
  ...scope,
  provider: isLiveProvider,
  credentialSource: literal("cloud", "byok"),
  requestId: id,
  tool: isLiveTool,
  inputRef: id
});
var toolFacts = record({
  currentGrant: isSkybergaGrant,
  streamGrant: isSkybergaGrant,
  allowAct: bool,
  capture: canCapture,
  consent: literal(true)
});

// ../../cand3/packages/skyberga/src/ink.ts
var INK_LIMITS = Object.freeze({
  maxOpsPerRequest: 8,
  maxKeepAnnotations: 32,
  maxVisibleAnnotations: 48,
  maxTextPerRequest: 2000,
  maxAnswerRequestText: 4000,
  maxLabelChars: 120,
  maxTextChars: 240,
  maxCardChars: 600,
  maxAnswerChars: 4000,
  minStrokePoints: 2,
  maxStrokePoints: 48,
  minInkSteps: 1,
  maxInkSteps: 64,
  minStepNumber: 1,
  maxStepNumber: 99,
  minWidth: 1,
  maxWidth: 24,
  minSpeed: 50,
  maxSpeed: 4000,
  defaultTtlMs: 6000,
  answerTtlMs: 15000,
  maxIdLength: 32,
  maxTargetIdLength: 64,
  maxFrameDimension: 16384
});
var INK_VERBS = Object.freeze([
  "box",
  "circle",
  "ellipse",
  "line",
  "arrow",
  "stroke",
  "pen",
  "marker",
  "step",
  "label",
  "text",
  "card",
  "answer",
  "erase",
  "clear"
]);
var isInkVerb = literal(...INK_VERBS);
var INK_COLORS = Object.freeze([
  "orange",
  "red",
  "amber",
  "green",
  "blue",
  "white",
  "black"
]);
var INK_ICONS = Object.freeze([
  "arrow.right",
  "arrow.down",
  "arrow.up",
  "arrow.left",
  "checkmark.circle",
  "exclamationmark.triangle",
  "info.circle",
  "magnifyingglass",
  "hand.point.up",
  "cursorarrow.click",
  "sparkles",
  "pencil",
  "star",
  "lock.shield"
]);
var isInkIcon = literal(...INK_ICONS);
var INK_SPEED_PRESETS = Object.freeze({
  slow: 260,
  normal: 750,
  fast: 1800
});
var INK_ERRORS = Object.freeze([
  "ink_invalid_op",
  "ink_out_of_bounds",
  "ink_too_many_ops",
  "ink_too_much_text",
  "ink_text_too_long",
  "ink_budget",
  "ink_target_not_allowed",
  "ink_secret_request",
  "ink_unavailable",
  "ink_paused"
]);
var isInkErrorCode = literal(...INK_ERRORS);

// ../../cand3/packages/skyberga/src/quick.ts
var QUICK_LIMITS = Object.freeze({
  maxInputChars: 240,
  maxFindQueryChars: 200,
  maxScrollNotches: 20,
  defaultScrollNotches: 3,
  pageScrollRatio: 0.85,
  ocrMaxLabels: 200,
  ocrMaxTextChars: 200,
  ocrTimeoutMs: 400
});
var VOICE_LIMITS = Object.freeze({
  sampleRateHz: 16000,
  frameMs: 20,
  maxBufferMs: 15000,
  minPauseMs: 350,
  defaultPauseMs: 400,
  maxPauseMs: 500,
  silenceCloseMs: 850,
  wakeDebounceMs: 1200,
  overlapDedupeWords: 6,
  maxTranscriptChars: 2000
});
var VERIFY_LIMITS = Object.freeze({
  defaultTimeoutMs: 3000,
  maxTimeoutMs: 8000,
  jevTimeoutMs: 1500,
  regionThreshold: 0.015,
  maxContradictionRechecks: 1,
  maxExpectTextChars: 120,
  maxGoalChars: 240,
  maxStepIdChars: 64
});
var QUICK_ERRORS = Object.freeze([
  "quick_unknown",
  "quick_unsupported",
  "quick_not_allowed",
  "quick_protected_app",
  "quick_ambiguous",
  "quick_target_missing",
  "quick_stale_target",
  "quick_review_cancelled",
  "quick_paused",
  "quick_url_invalid"
]);
var VOICE_ERRORS = Object.freeze([
  "voice_unavailable",
  "voice_local_unavailable",
  "voice_wake_required",
  "voice_permission_denied",
  "voice_language_missing"
]);
var VERIFY_ERRORS = Object.freeze([
  "verify_unconfirmed",
  "verify_failed",
  "plan_aborted",
  "plan_step_failed"
]);
var STEP_EXPECTATION_KINDS = Object.freeze(["tree_text", "region_change", "none"]);
var VERIFICATION_VERDICTS = Object.freeze(["complete", "incomplete", "unknown"]);
var STEP_VERIFY_RESULTS = Object.freeze(["verified", "failed", "unknown"]);
var isQuickErrorCode = literal(...QUICK_ERRORS);
var isVoiceErrorCode = literal(...VOICE_ERRORS);
var isVerifyErrorCode = literal(...VERIFY_ERRORS);
var isStepExpectationKind = literal(...STEP_EXPECTATION_KINDS);
var isVerificationVerdict = literal(...VERIFICATION_VERDICTS);
var isStepVerifyResult = literal(...STEP_VERIFY_RESULTS);
var hasControlChar = (value) => Array.from(value).some((char) => {
  const code = char.charCodeAt(0);
  return code < 32 || code === 127;
});
var expectText = (value) => typeof value === "string" && value.length >= 1 && value.length <= VERIFY_LIMITS.maxExpectTextChars && value.trim().length > 0 && !hasControlChar(value);
var thresholdNumber = refine(finite, (value) => value > 0 && value <= 1);
var nonNegativeFinite = refine(finite, (value) => value >= 0);
var isTreeTextExpectation = record({ kind: literal("tree_text"), text: expectText }, { caseSensitive: bool });
var isRegionChangeExpectation = record({ kind: literal("region_change") }, { rect: isBounds, threshold: thresholdNumber });
var isNoneExpectation = record({ kind: literal("none") });
var isVerificationJournalEntry = record({
  expectation: isStepExpectationKind,
  result: isStepVerifyResult,
  waitedMs: nonNegativeFinite
}, {
  verdict: isVerificationVerdict,
  code: isVerifyErrorCode,
  rechecked: bool,
  retryEligible: bool
});
var MODEL_MESSAGES = Object.freeze({
  quick_unknown: "Local quick command did not match a known instant action.",
  quick_unsupported: "This local quick command is not supported on this device.",
  quick_not_allowed: "This local quick command is not allowed in the current session mode.",
  quick_protected_app: "Instant commands cannot act on a protected app or the Skyberga panel.",
  quick_ambiguous: "Multiple matching labels were found; ask the user to clarify.",
  quick_target_missing: "No matching target was found in the active window.",
  quick_stale_target: "The target moved or changed after approval; re-observe before trying again.",
  quick_review_cancelled: "The user cancelled the approval card for this click.",
  quick_paused: "The Skyberga session is paused.",
  quick_url_invalid: "Only plain http or https URLs without credentials can be opened."
});
var VOICE_MODEL_MESSAGES = Object.freeze({
  voice_unavailable: "Voice input is unavailable right now.",
  voice_local_unavailable: "On-device speech recognition is unavailable on this device.",
  voice_wake_required: "Say the configured wake word before issuing a continuous voice command.",
  voice_permission_denied: "macOS has not allowed the microphone or speech recognition.",
  voice_language_missing: "This Mac has no on-device speech recognition for this language."
});
var VERIFY_MODEL_MESSAGES = Object.freeze({
  verify_unconfirmed: "Could not confirm the expected result from current screen evidence.",
  verify_failed: "The expected change did not appear on the target window.",
  plan_aborted: "Stopped the plan because an unexpected dialog or window change appeared.",
  plan_step_failed: "Stopped the plan because a step did not produce its expected effect."
});
// ../../cand3/packages/skyberga/src/live-caption.ts
var LIVE_CAPTION_MAX = 200;
var isLiveCaptionKind = literal("user", "model", "step");
var unsafe = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
var captionText = (value) => typeof value === "string" && value.length > 0 && value.length <= LIVE_CAPTION_MAX * 2 && value.trim() === value && !unsafe.test(value) && Array.from(value).length <= LIVE_CAPTION_MAX;
var isLiveCaption = record({
  sessionId: id,
  generation: counter,
  kind: isLiveCaptionKind,
  text: captionText
});
// ../../cand3/packages/skyberga/src/v1.5.ts
var LIVE_TOOLS_V15 = Object.freeze([...LIVE_TOOLS, "draw"]);
var isLiveToolV15 = literal(...LIVE_TOOLS_V15);
var isLiveToolRequestV15 = record({
  ...scope,
  provider: isLiveProvider,
  credentialSource: literal("cloud", "byok"),
  requestId: id,
  tool: isLiveToolV15,
  inputRef: id
});
var toolFactsV15 = record({
  currentGrant: isSkybergaGrant,
  streamGrant: isSkybergaGrant,
  allowAct: bool,
  capture: canCapture,
  consent: literal(true)
});

// ../../cand3/apps/desktop/src/mexerica/skyberga/quick-preferences.ts
var DEFAULT_WAKE_WORD = "skyberga";
var DISABLED_QUICK_SETTINGS = Object.freeze({
  enabled: false,
  ink: false,
  instant: false,
  instantInShow: false,
  voiceLocalOnly: false,
  voiceLocal: false,
  voiceContinuous: false,
  wakeWord: DEFAULT_WAKE_WORD,
  verify: false,
  verifyRetryOnce: false,
  flow: false
});
var DEFAULT_QUICK_SETTINGS = Object.freeze({
  ...DISABLED_QUICK_SETTINGS,
  enabled: true,
  ink: true,
  instant: true,
  voiceLocal: true
});
var QUICK_BOOLEAN_FIELDS = [
  "enabled",
  "ink",
  "instant",
  "instantInShow",
  "voiceLocalOnly",
  "voiceLocal",
  "voiceContinuous",
  "verify",
  "verifyRetryOnce",
  "flow"
];
var QUICK_FIELDS = [...QUICK_BOOLEAN_FIELDS, "wakeWord"];
// ../../cand3/apps/desktop/src/mexerica/skyberga/settings-shape.ts
var optionalKeyFields = [
  "openrouterKeySaved",
  "geminiKeySaved",
  "openaiKeySaved",
  "geminiMexericaKeyAvailable",
  "openaiMexericaKeyAvailable",
  "geminiOAuthOnly",
  "openaiOAuthOnly"
];
var reuseField = {
  gemini: "geminiReuseMexericaKey",
  openai: "openaiReuseMexericaKey"
};
var reuseFields = Object.values(reuseField);
var liveKeyFields = ["geminiLiveKeySaved", "openaiRealtimeKeySaved"];
var STATE_OPTIONAL = [...optionalKeyFields, ...reuseFields, ...liveKeyFields];
var REASONS = new Set([
  "offline",
  "invalid_key",
  DECISION_ERRORS.gemini.invalid_key,
  "missing_key",
  "budget_exhausted",
  "consent_required"
]);
// ../../cand3/apps/desktop/electron/main/mexerica/skyberga/settings-wire.ts
var keyStatusFields = [
  "keySaved",
  ...optionalKeyFields
];
var SETTINGS_IPC = {
  liveChange: "skyberga:v2:settings:liveChange",
  load: "skyberga:v2:settings:load",
  update: "skyberga:v2:settings:update",
  pickApp: "skyberga:v2:settings:pickApp",
  openKeyPrompt: "skyberga:v2:settings:openKeyPrompt",
  testConnection: "skyberga:v2:settings:testConnection",
  engine: "skyberga:v2:settings:engine",
  crop: "skyberga:v2:getCropPreviewSrc",
  focus: "skyberga:v2:focusRequest",
  resize: "skyberga:v2:resizeContent"
};

// ../../cand3/apps/desktop/electron/main/mexerica/skyberga/host-wire.ts
var HOST_IPC = "skyberga:v2:host";
var AVAILABILITY_IPC = "skyberga:v2:availability";

// ../../cand3/apps/desktop/src/mexerica/skyberga/bridge.ts
function acceptSnapshot(current, next) {
  if (!isSessionSnapshot(next))
    return current;
  if (current?.sessionId !== next.sessionId)
    return next;
  if (next.generation < current.generation)
    return current;
  if (next.generation === current.generation && next.revision <= current.revision)
    return current;
  return next;
}
function canResumeSession(snapshot) {
  return isSessionSnapshot(snapshot) && snapshot.state === "paused_human" && snapshot.canResume;
}

// ../../cand3/apps/desktop/src/mexerica/skyberga/memory-bridge.ts
var DEFAULT_DECISION = {
  source: "cloud",
  consent: true,
  availability: "available"
};
var BLOCKED_RESUME = {
  secureInput: "secure_input",
  tapLost: "tap_lost",
  disconnected: "comm_error"
};
function carry(from) {
  return {
    sessionId: from.sessionId,
    generation: from.generation,
    revision: from.revision + 1,
    mode: from.mode,
    jevSource: from.jevSource,
    decision: from.decision,
    pauseReason: null,
    error: null,
    approval: null,
    selection: null,
    overlay: null
  };
}
function revoke(from) {
  return { ...carry(from), generation: from.generation + 1, revision: 1 };
}
var to = (snapshot) => ({ snapshot });
var refuse2 = (error) => ({ error });
function resume(current) {
  if (current.state !== "paused_human")
    return refuse2("invalid_command");
  if (!canResumeSession(current))
    return refuse2(BLOCKED_RESUME[current.pauseReason] ?? "busy_human");
  return to({ ...carry(current), state: "observing", activity: "resolving" });
}
function inMode(current, mode) {
  const { verified: _verified, via: _via, observedSummary: _seen, ...rest } = current;
  return { ...rest, revision: current.revision + 1, mode };
}
function setMode(current, command) {
  if (current.state !== "acting" && current.state !== "awaiting_approval")
    return to(inMode(current, command.mode));
  if (command.mode !== "show")
    return to(current);
  return to({ ...revoke(current), mode: "show", state: "observing", activity: "resolving" });
}
function respondApproval2(current, command, now) {
  if (current.state !== "awaiting_approval" || current.approval.ticketId !== command.ticketId)
    return refuse2("approval_invalid");
  if (now >= current.approval.expiresAt)
    return refuse2("approval_expired");
  if (command.decision === "deny")
    return to({
      ...revoke(current),
      state: "paused_human",
      canResume: true,
      activity: "none",
      pauseReason: "approvalDeclined"
    });
  return to({
    ...carry(current),
    mode: current.mode,
    state: "acting",
    activity: "preparing",
    action: current.approval.action,
    overlay: current.overlay
  });
}
function confirmCrop(current, command, now) {
  if (current.state !== "confirming_crop")
    return refuse2("invalid_command");
  if (current.selection.selectionId !== command.selectionId)
    return refuse2("invalid_command");
  if (command.confirmed && !confirmsCurrentCrop(current, command, now))
    return refuse2("cancelled");
  return to({ ...carry(current), state: "idle", activity: "none" });
}
function configureDecision(current, command) {
  const decision = {
    source: command.source,
    consent: command.consent,
    availability: "available"
  };
  return to({ ...current, revision: current.revision + 1, jevSource: command.source, decision });
}
function apply(current, command, now) {
  const paused = { state: "paused_human", canResume: true, activity: "none" };
  switch (command.type) {
    case "stop":
      return to({
        ...revoke(current),
        state: "stopped",
        activity: "none",
        summary: { shown: 0, completed: 0, approved: 0, cancelled: 0, uncertain: 0 }
      });
    case "pause":
      return to({ ...revoke(current), ...paused, pauseReason: "manual" });
    case "resume":
      return resume(current);
    case "beginPointing":
      return to({ ...revoke(current), state: "pointing", activity: "selecting" });
    case "endPointing":
      return current.state === "pointing" ? to({ ...carry(current), ...paused, pauseReason: "pointingEnded" }) : refuse2("invalid_command");
    case "setMode":
      return setMode(current, command);
    case "respondApproval":
      return respondApproval2(current, command, now);
    case "confirmPointingCrop":
      return confirmCrop(current, command, now);
    case "configureDecision":
      return configureDecision(current, command);
  }
}
function createMemoryBridge(initial = null, options = {}) {
  const now = options.now ?? Date.now;
  const listeners = new Set;
  const commands = [];
  let current = initial;
  let sessions = 0;
  function publish(next) {
    current = next;
    for (const listener of listeners)
      listener(next);
  }
  function start() {
    if (current && current.state !== "stopped")
      return { ok: false, error: "busy_session" };
    sessions += 1;
    const decision = current?.decision ?? options.decision ?? DEFAULT_DECISION;
    publish({
      sessionId: `memory-session-${String(sessions)}`,
      generation: 1,
      revision: 1,
      mode: DEFAULT_MODE,
      jevSource: decision.source,
      decision,
      state: "idle",
      activity: "none",
      pauseReason: null,
      error: null,
      approval: null,
      selection: null,
      overlay: null
    });
    return current ? { ok: true, snapshot: current } : { ok: false, error: "invalid_command" };
  }
  function scoped(command) {
    if (current?.sessionId !== command.sessionId || current.state === "stopped")
      return { ok: false, error: "invalid_command" };
    if (current.generation !== command.generation)
      return { ok: false, error: "stale_generation" };
    const outcome = apply(current, command, now());
    if ("snapshot" in outcome) {
      publish(outcome.snapshot);
      return { ok: true, snapshot: outcome.snapshot };
    }
    if (outcome.error === "approval_expired")
      publish({
        ...revoke(current),
        state: "paused_human",
        canResume: true,
        activity: "none",
        pauseReason: "approvalExpired"
      });
    if (outcome.error === "cancelled")
      publish({ ...carry(current), state: "idle", activity: "none" });
    return { ok: false, error: outcome.error };
  }
  return {
    commands,
    current: () => current,
    getSnapshot: () => Promise.resolve(current),
    command(command) {
      if (!isSessionCommand(command))
        return Promise.resolve({ ok: false, error: "invalid_command" });
      commands.push(command);
      return Promise.resolve(command.type === "start" ? start() : scoped(command));
    },
    onSnapshot(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    push(snapshot) {
      const next = acceptSnapshot(current, snapshot);
      if (next && next !== current)
        publish(next);
    }
  };
}
// ../../cand3/packages/skyberga/src/v1.2.ts
var DEFAULT_MODE2 = "show";
var {
  isSessionCommand: isSessionCommand2,
  isSessionSnapshot: isSessionSnapshot2,
  confirmsCurrentCrop: confirmsCurrentCrop2,
  isCommandReply: isCommandReply2,
  isPointPinResult: isPointPinResult2,
  checkPointPaste: checkPointPaste2
} = createSessionGuards(isJevSource, isDecisionConfig, isErrorCode, (source, error) => (error !== "byok_unavailable" || source === "byok") && (error !== "cloud_unavailable" && error !== "budget_exhausted" || source === "cloud"));

// ../../cand3/packages/skyberga/src/fixtures.ts
var FIXTURE_NOW = 1800000000000;
function createSkybergaFixtures(now = FIXTURE_NOW) {
  const base = {
    sessionId: "session-demo",
    generation: 3,
    revision: 1,
    mode: DEFAULT_MODE2,
    jevSource: "cloud",
    decision: { source: "cloud", availability: "available", consent: true },
    activity: "none",
    pauseReason: null,
    approval: null,
    selection: null,
    overlay: null,
    error: null
  };
  const overlay = {
    appName: "Safari",
    redactedWindowTitle: "Revisar pedido",
    displayId: "display-1",
    windowId: 72,
    appPid: 321,
    scale: 2,
    snapshotId: "snapshot-1",
    bounds: { x: 820, y: 482, width: 124, height: 36 },
    semantic: {
      role: "AXButton",
      redactedLabel: "Enviar",
      hierarchy: ["AXWindow", "AXGroup"],
      relativeBounds: { x: 640, y: 382, width: 124, height: 36 }
    }
  };
  const paused = { ...base, state: "paused_human", canResume: true };
  const error = { ...base, state: "error" };
  return {
    idle: { ...base, state: "idle" },
    pointing: { ...base, state: "pointing", activity: "selecting" },
    observing: { ...base, state: "observing", activity: "highlighting", overlay },
    acting: {
      ...base,
      state: "acting",
      mode: "act",
      activity: "dispatching",
      action: "click",
      overlay
    },
    awaiting_approval: {
      ...base,
      state: "awaiting_approval",
      mode: "act",
      activity: "approval",
      overlay,
      approval: {
        sessionId: base.sessionId,
        generation: base.generation,
        windowId: overlay.windowId,
        appPid: overlay.appPid,
        requestId: "request-demo",
        ticketId: "ticket-demo",
        action: "click",
        decision: "pending",
        redactedSummary: "Clique esquerdo em “Enviar”, uma vez, sem modificadores",
        argsHash: "a".repeat(64),
        targetHash: "b".repeat(64),
        issuedAt: now,
        expiresAt: now + APPROVAL_TTL_MS
      }
    },
    paused_human: { ...paused, pauseReason: "takeover" },
    paused_mouse: { ...paused, pauseReason: "mouse" },
    paused_keyboard: { ...paused, pauseReason: "keyboard" },
    paused_pointing: { ...paused, pauseReason: "pointing" },
    approval_declined: { ...paused, mode: "act", pauseReason: "approvalDeclined" },
    approval_expired: { ...paused, mode: "act", pauseReason: "approvalExpired" },
    tunnel_lost: { ...paused, canResume: false, pauseReason: "disconnected" },
    stopped: {
      ...base,
      state: "stopped",
      summary: { shown: 3, completed: 1, approved: 1, cancelled: 1, uncertain: 0 }
    },
    stopped_uncertain: {
      ...base,
      state: "stopped",
      mode: "act",
      summary: { shown: 2, completed: 1, approved: 2, cancelled: 0, uncertain: 1 }
    },
    error_409: { ...error, error: "busy_human" },
    error_403: { ...error, error: "policy_denied" },
    byok_unavailable: {
      ...error,
      error: "byok_unavailable",
      jevSource: "byok",
      decision: { source: "byok", availability: "missing_key", consent: true }
    },
    cloud_unavailable: {
      ...error,
      error: "cloud_unavailable",
      decision: { ...base.decision, availability: "offline" }
    },
    budget_exhausted: {
      ...error,
      error: "budget_exhausted",
      decision: { ...base.decision, availability: "budget_exhausted" }
    },
    comm_error: { ...error, error: "comm_error" },
    forbidden_surface: { ...error, error: "forbidden_surface" },
    confirming_crop: {
      ...base,
      state: "confirming_crop",
      activity: "preview",
      selection: {
        selectionId: "selection-demo",
        recipientName: "Mike",
        redactionCount: 3,
        createdAt: now,
        displayId: overlay.displayId,
        windowId: overlay.windowId,
        appPid: overlay.appPid,
        scale: overlay.scale,
        bounds: overlay.bounds,
        ax: overlay.semantic,
        cropPreviewRef: "crop-demo",
        confirmation: "pending"
      }
    },
    secure_input: { ...paused, canResume: false, pauseReason: "secureInput" },
    tap_lost: { ...paused, canResume: false, pauseReason: "tapLost" },
    byok_ready: {
      ...base,
      state: "idle",
      jevSource: "byok",
      decision: { source: "byok", availability: "available", consent: true }
    },
    consent_required: {
      ...error,
      error: "consent_required",
      decision: { ...base.decision, consent: false }
    }
  };
}
var skybergaFixtures = createSkybergaFixtures();
function createPointFixtures(now = FIXTURE_NOW) {
  const { pointing, confirming_crop, paused_pointing } = createSkybergaFixtures(now);
  const pins = [
    {
      pinId: "pin-send",
      index: 1,
      kind: "ax",
      bounds: confirming_crop.selection.bounds,
      appName: "Safari",
      elementLabel: "Enviar",
      capturedAt: now
    },
    {
      pinId: "pin-area",
      index: 2,
      kind: "region",
      bounds: { x: -180, y: 120, width: 140, height: 90 },
      appName: "Safari",
      elementLabel: "Região",
      cropRef: "crop-area",
      capturedAt: now
    }
  ];
  const pointReply = {
    id: "reply-send",
    text: "Confira o pedido antes de enviar.",
    createdAt: now,
    canPasteToTarget: true
  };
  return {
    dragging: { ...pointing, pins, dragRegion: { x: 190, y: 324, width: 96, height: 72 } },
    preview: { ...confirming_crop, pins, dragRegion: null },
    answered: { ...paused_pointing, pointReply },
    blocked: {
      ...paused_pointing,
      pointReply: {
        ...pointReply,
        canPasteToTarget: false,
        pasteBlockedReason: "window_changed"
      }
    }
  };
}
var pointFixtures = createPointFixtures();
function createV12Fixtures(now = FIXTURE_NOW) {
  const { acting, awaiting_approval, idle } = createSkybergaFixtures(now);
  const background = {
    ...acting,
    mode: "background",
    activity: "verifying",
    via: "ax-press"
  };
  const verified = { verified: true, via: "ax-press", observedSummary: "state_changed" };
  const openrouter = {
    ...idle,
    jevSource: "openrouter",
    decision: {
      source: "openrouter",
      model: JEV_MODELS.openrouter,
      consent: true,
      availability: "available"
    }
  };
  const result = {
    sessionId: acting.sessionId,
    generation: acting.generation,
    requestId: "request-demo",
    action: acting.action
  };
  return {
    snapshots: {
      background,
      background_approval: { ...awaiting_approval, mode: "background" },
      background_verified: { ...idle, mode: "background", revision: 2, ...verified },
      openrouter,
      openrouter_missing: {
        ...openrouter,
        decision: { ...openrouter.decision, availability: "missing_key" }
      }
    },
    results: {
      verified: {
        ...result,
        status: "completed",
        verification: "verified",
        uncertainExecution: false,
        ...verified
      },
      uncertain: {
        ...result,
        status: "failed",
        error: "verification_failed",
        verification: "unknown",
        uncertainExecution: true,
        verified: false,
        via: "pid-events",
        observedSummary: "unconfirmed"
      }
    },
    keys: {
      legacy: { keySaved: true },
      openrouter: { keySaved: false, openrouterKeySaved: true }
    }
  };
}
var v12Fixtures = createV12Fixtures();
function createV13Fixtures(now = FIXTURE_NOW) {
  const { idle, confirming_crop } = createSkybergaFixtures(now);
  const gemini = {
    ...idle,
    jevSource: "gemini",
    decision: {
      source: "gemini",
      model: JEV_MODELS2.gemini,
      consent: true,
      availability: "available"
    }
  };
  const openai = {
    ...idle,
    jevSource: "openai",
    decision: {
      source: "openai",
      model: JEV_MODELS2.openai,
      consent: true,
      availability: "available"
    }
  };
  const pending = {
    sessionId: idle.sessionId,
    generation: idle.generation,
    requestId: "request-demo"
  };
  return {
    keys: {
      gemini: { keySaved: false, geminiKeySaved: true },
      gemini_mexerica: { keySaved: false, geminiMexericaKeyAvailable: true },
      antigravity_oauth: { keySaved: false, geminiOAuthOnly: true },
      openai: { keySaved: false, openaiKeySaved: true },
      openai_mexerica: { keySaved: false, openaiMexericaKeyAvailable: true },
      codex_oauth: { keySaved: false, openaiOAuthOnly: true }
    },
    reuse: {
      gemini: { source: "gemini", consent: true, reuseMexericaKey: true },
      openai: { source: "openai", consent: true, reuseMexericaKey: true }
    },
    snapshots: {
      gemini,
      openai,
      gemini_crop: { ...confirming_crop, jevSource: "gemini", decision: gemini.decision },
      openai_crop: { ...confirming_crop, jevSource: "openai", decision: openai.decision },
      gemini_missing: {
        ...gemini,
        state: "error",
        error: "gemini_missing_key",
        decision: { ...gemini.decision, availability: "missing_key" }
      },
      openai_missing: {
        ...openai,
        state: "error",
        error: "openai_missing_key",
        decision: { ...openai.decision, availability: "missing_key" }
      },
      gemini_offline: {
        ...gemini,
        state: "error",
        error: "gemini_unavailable",
        decision: { ...gemini.decision, availability: "offline" }
      },
      openai_offline: {
        ...openai,
        state: "error",
        error: "openai_unavailable",
        decision: { ...openai.decision, availability: "offline" }
      }
    },
    results: {
      gemini: {
        ...pending,
        source: "gemini",
        model: JEV_MODELS2.gemini,
        status: "decided",
        confidence: 0.97,
        risk: "approval",
        candidateId: "candidate-demo"
      },
      openai: {
        ...pending,
        source: "openai",
        model: JEV_MODELS2.openai,
        status: "decided",
        confidence: 0.97,
        risk: "approval",
        candidateId: "candidate-demo"
      },
      gemini_failed: {
        ...pending,
        source: "gemini",
        model: JEV_MODELS2.gemini,
        status: "error",
        code: "failed"
      },
      openai_failed: {
        ...pending,
        source: "openai",
        model: JEV_MODELS2.openai,
        status: "error",
        code: "failed"
      }
    }
  };
}
var v13Fixtures = createV13Fixtures();
function createV14Fixtures(now = FIXTURE_NOW) {
  const scope = { sessionId: "live-demo", generation: 3 };
  const gemini = {
    provider: "gemini_live",
    credentialSource: "cloud",
    voiceEnabled: true,
    videoEnabled: true,
    maxFps: 1,
    bargeInBudgetMs: 50
  };
  const openai = {
    ...gemini,
    provider: "openai_realtime",
    credentialSource: "byok"
  };
  const base = { ...scope, revision: 1, updatedAt: now, config: gemini };
  const silent = {
    active: false,
    micLive: false,
    screenLive: false,
    speaking: false,
    pausedReason: null,
    provider: gemini.provider
  };
  const listening = {
    ...silent,
    state: "live_listening",
    active: true,
    micLive: true,
    screenLive: true,
    framesSent: 1
  };
  const paused = { ...base, generation: scope.generation + 1, revision: 4 };
  const snapshots = {
    off: { ...base, config: null, broadcast: { ...silent, provider: null, state: "live_off" } },
    connecting: { ...base, broadcast: { ...silent, state: "live_connecting" } },
    listening: { ...base, revision: 2, broadcast: listening },
    speaking: {
      ...base,
      revision: 3,
      broadcast: { ...listening, state: "live_speaking", speaking: true }
    },
    openai: {
      ...base,
      sessionId: "openai-demo",
      config: openai,
      broadcast: { ...listening, provider: openai.provider }
    },
    protected_app: {
      ...paused,
      broadcast: { ...silent, state: "live_paused", pausedReason: "protected_app" }
    },
    secure_input: {
      ...paused,
      broadcast: { ...silent, state: "live_paused", pausedReason: "secure_input" }
    },
    barge_in: {
      ...paused,
      updatedAt: now + 32,
      broadcast: {
        ...silent,
        state: "live_paused",
        pausedReason: "user_interrupted",
        lastBargeInMs: 32
      }
    }
  };
  const commands = {
    start: { ...scope, type: "startLive", config: gemini },
    stop: { ...scope, type: "stopLive" },
    mute: { ...scope, type: "muteMic" },
    unmute: { ...scope, type: "unmuteMic" },
    interrupt: { ...scope, type: "bargeIn", cause: "escape" }
  };
  const approval = {
    ...scope,
    provider: gemini.provider,
    credentialSource: gemini.credentialSource,
    requestId: "live-request-demo",
    tool: "background",
    inputRef: "input-demo"
  };
  return { configs: { gemini, openai }, snapshots, commands, approval };
}
var v14Fixtures = createV14Fixtures();
function createV15Fixtures() {
  const inkRequest = {
    frameId: "frame-demo",
    frameSize: { width: 1280, height: 800 },
    ops: [
      {
        op: "arrow",
        id: "save-arrow",
        x1: 120,
        y1: 140,
        x2: 280,
        y2: 220,
        label: "Save here",
        color: "orange",
        keep: true
      },
      {
        op: "card",
        id: "save-card",
        target: "#practice-save",
        text: "Click Save to persist your change.",
        icon: "info.circle"
      }
    ]
  };
  const drawToolRequest = {
    sessionId: "live-demo",
    generation: 3,
    provider: "gemini_live",
    credentialSource: "cloud",
    requestId: "live-draw-demo",
    tool: "draw",
    inputRef: "ink-input-demo"
  };
  return { inkRequest, drawToolRequest };
}
var v15Fixtures = createV15Fixtures();

// ajustes.ts
var state = { enabled: true, allowAct: false, listenWhilePointing: true, shortcuts: { pointAndAsk: "ctrl+shift", focusHud: "ctrl+shift+space" }, mandatoryApps: [{ bundleId: "com.apple.Passwords", name: "Senhas" }, { bundleId: "com.apple.keychainaccess", name: "Acesso às Chaves" }, { bundleId: "com.apple.systempreferences", name: "Ajustes do Sistema" }, { bundleId: "com.1password.1password", name: "1Password" }, { bundleId: "com.bitwarden.desktop", name: "Bitwarden" }, { bundleId: "com.apple.Terminal", name: "Terminal" }, { bundleId: "com.apple.wallet", name: "Carteira" }, { bundleId: "com.apple.FaceTime", name: "FaceTime" }], userApps: [], decision: { source: "cloud", consent: false, availability: "available" }, keySaved: false, cloudSpend: null };
var load = async () => state;
var settings = { load, update: load, pickApp: async () => null, openKeyPrompt: async () => ({ saved: false }), testConnection: async () => ({ ok: false, reason: "offline" }) };

// foco.ts
var { DIST, CLICA, TECLA, SAIDA, ROTULO } = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "cfg.json"), "utf8"));
var TYPES = { html: "text/html", js: "text/javascript", css: "text/css", woff2: "font/woff2", svg: "image/svg+xml", png: "image/png", webp: "image/webp" };
var wait = (ms) => new Promise((r) => setTimeout(r, ms));
var file = path.join(SAIDA, `foco-${ROTULO}.txt`);
writeFileSync(file, "");
var say = (t) => {
  appendFileSync(file, t + `
`);
  console.log(t);
};
var go = (bin, args) => new Promise((r) => execFile(bin, args.map(String), (e, _o, s) => {
  if (e)
    say(`ferramenta: ${s || e}`);
  r();
}));
var front = () => spawnSync("lsappinfo", ["info", "-only", "name", spawnSync("lsappinfo", ["front"], { encoding: "utf8" }).stdout.trim()], { encoding: "utf8" }).stdout.trim();
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
process.on("unhandledRejection", (e) => {
  say("ERRO " + String(e?.stack ?? e).slice(0, 700));
  app.exit(1);
});
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  let bridge = createMemoryBridge(null), hud, events = [], replies = [], t0 = 0;
  sessions.fromPartition("skyberga-hud").protocol.handle("app", (req) => {
    const f = path.join(DIST, "dist", decodeURIComponent(new URL(req.url).pathname));
    try {
      return new Response(readFileSync(f), { headers: { "content-type": TYPES[f.split(".").pop()] ?? "application/octet-stream" } });
    } catch {
      return new Response("no", { status: 404 });
    }
  });
  const owner = { userId: "u", deviceId: "d", conversationId: "demo" };
  const controller = {
    snapshot: () => bridge.getSnapshotSync(),
    owns: () => true,
    subscribe: (cb) => {
      push = cb;
      return () => {};
    },
    command: async (_o, c) => {
      const r = await bridge.command(c);
      replies.push(`${c.decision ?? c.type}: main aceitou`);
      return r;
    }
  };
  let push = () => {};
  registerSkybergaIpc(ipcMain, controller, (sender) => hud && sender === hud.win.webContents ? { url: HUD_URL, owner: () => owner, approvalFocused: (id) => {
    const ok = hud.approvalFocused(id);
    if (!ok)
      replies.push("approve: main recusou");
    return ok;
  } } : undefined);
  ipcMain.handle(HOST_IPC, (_e, r) => r?.type === "context" ? "demo" : null);
  ipcMain.handle(AVAILABILITY_IPC, () => "ready");
  ipcMain.handle(SETTINGS_IPC.load, () => settings.load());
  ipcMain.handle(SETTINGS_IPC.engine, () => null);
  ipcMain.handle(SETTINGS_IPC.resize, (_e, size) => {
    hud.resizeContent(size);
    hud.setClickThrough(false);
  });
  const registered = globalShortcut.register("Control+Shift+Space", () => {
    const ticket = bridge.getSnapshotSync()?.approval?.ticketId, focus = ticket ? "approval" : "composer";
    t0 = Date.now();
    events.push("atalho");
    hud.setFocus(focus, ticket);
    hud.win.webContents.mainFrame.send(SETTINGS_IPC.focus, focus);
    events.push(`logo depois: foco=${hud.win.isFocused()}`);
  });
  const js = (c) => hud.win.webContents.executeJavaScript(c);
  async function open() {
    if (hud)
      hud.win.destroy();
    bridge = createMemoryBridge(createSkybergaFixtures(Date.now()).awaiting_approval);
    bridge.getSnapshotSync = () => bridge.current();
    bridge.onSnapshot((s) => push(s));
    events = [];
    replies = [];
    t0 = Date.now();
    hud = createSkybergaHudWindow(BrowserWindow, { anchor: true, document: HUD_URL, partition: "skyberga-hud", preload: path.join(DIST, "dist-electron/preload.cjs"), onInputScope: () => {} });
    for (const e of ["focus", "blur"])
      hud.win.on(e, () => events.push(`${e}@${Date.now() - t0}ms`));
    await hud.ready;
    await js(`localStorage.setItem('nuphos.locale', 'pt-BR')`);
    hud.win.webContents.reload();
    await new Promise((r) => hud.win.webContents.once("did-finish-load", r));
    hud.show();
    await wait(1800);
  }
  const click = async (n) => {
    const r = await js(`(() => { const r = document.querySelectorAll('[role="group"][data-focused] button')[${n}]?.getBoundingClientRect(); return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null })()`);
    if (!r)
      return say("   (o botão não está mais na tela)");
    const b = hud.win.getBounds();
    await go(CLICA, [b.x + r.x, b.y + r.y, 1, 0]);
    await wait(500);
  };
  const state = async () => `foco da janela=${hud.win.isFocused()} aceitaria=${hud.approvalFocused("ticket-demo")} cartão em foco=${await js(`document.querySelector('[role="group"][data-focused]')?.dataset.focused ?? 'sem cartão'`)} da página=${await js("document.hasFocus()")}`;
  const text = async () => JSON.stringify((await js("document.body.innerText")).split(`
`).filter(Boolean).slice(0, 9));
  const pic = async (n) => writeFileSync(path.join(SAIDA, `foco-${ROTULO}-${n}.png`), (await hud.win.webContents.capturePage()).toPNG());
  const other = async () => {
    spawnSync("open", ["-a", "TextEdit"]);
    await wait(1500);
  };
  say(`atalho registrado=${registered}; app da frente no começo: ${front()}`);
  await open();
  await other();
  say(`
1) SEM ATALHO, outro app na frente: ${front()}; ${await state()}`);
  await click(0);
  say(`   clique em Aprovar -> ${JSON.stringify(replies)}; ${await state()}`);
  say(`   tela: ${await text()}`);
  await pic("recusado");
  await click(0);
  say(`   outro clique em Aprovar -> ${JSON.stringify(replies)}`);
  await go(TECLA, []);
  await wait(900);
  await click(0);
  say(`   atalho e clique em Aprovar -> ${JSON.stringify(replies)}; ${events.join(", ")}`);
  await click(1);
  say(`   clique em Recusar -> ${JSON.stringify(replies)}`);
  for (let i = 1;i <= 3; i++) {
    await open();
    await other();
    events = [];
    await go(TECLA, []);
    await wait(1200);
    say(`
2.${i}) ATALHO, outro app na frente: ${front()}; ${await state()}; ${events.join(", ")}`);
    if (i === 1)
      await pic("atalho");
    await click(0);
    say(`   clique em Aprovar -> ${JSON.stringify(replies)}; ${events.join(", ")}; frente ${front()}`);
  }
  await open();
  await other();
  events = [];
  await go(TECLA, []);
  await wait(1200);
  const antes = await state();
  await go(TECLA, ["enter"]);
  await wait(600);
  say(`
3) ATALHO e Enter: antes ${antes} -> ${JSON.stringify(replies)}`);
  say(`
4) O que esta máquina deixa ganhar foco`);
  for (const [n, o] of [["janela comum", {}], ["painel", { type: "panel" }], ["painel que nasce sem foco", { type: "panel", focusable: false }], ["painel sem moldura", { type: "panel", frame: false }]]) {
    await other();
    const w = new BrowserWindow({ width: 300, height: 200, show: false, ...o });
    w.loadURL("data:text/html,<input autofocus>");
    w.showInactive();
    await wait(600);
    if ("focusable" in o)
      w.setFocusable(true);
    w.focus();
    const now = w.isFocused();
    await wait(1000);
    const passive = w.isFocused();
    app.focus({ steal: true });
    w.focus();
    await wait(1000);
    say(`   ${n}: focus() -> logo ${now}, 1 s depois ${passive}; com o app trazido à frente ${w.isFocused()}; frente ${front()}`);
    w.destroy();
  }
  say("FIM");
  app.exit(0);
});
