// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  attachDebugger,
  debuggerAttachment,
  detachDebugger,
  isAttached,
  onDebuggerDetach,
  type AttachmentCheck,
} from './debugger-hub'
import { captureSurface, untilCaptureEnds, type CaptureSource } from './capture-surface'
import {
  endGuardScript,
  guardScript,
  readFactsScript,
  readMoneyScript,
  verdictScript,
} from './action-guard'
import {
  PROTECTED_FIELD,
  SHOWN_NAME,
  actionLock,
  amountsIn,
  framesMoney,
  isPayment,
  lookUnseen,
  needsFacts,
  sameMoney,
  sendingOf,
  sendsByKeys,
} from './action-lock'
import { finalTotal, namesTotal } from './pay-total'
import { onDownloadEvent, reportDownloads, startedDownloads } from './downloads'
import { keyEvents } from './keyboard'
import { DATA_RESOURCE_TYPES, NetworkDevtoolsTracker } from './network-devtools'
import { WRITES_FIELD, describeChanges, pageStateScript, proofOf } from './page-changes'
import { isWebUrl } from '../shared/protocol'

import type { GuardVerdict } from './action-guard'
import type { ActionFacts, FoundLock, Money } from './action-lock'
import type { PageChanges, PageDialog, PageState, StepProof, Watched } from './page-changes'
import type { ActionTarget, BrowserAction } from '../shared/protocol'

export type SnapshotElement = {
  ref: string
  tag: string
  role?: string
  type?: string
  text: string
  sensitive?: boolean
  rect: { x: number; y: number; width: number; height: number }
}

export type TabSnapshot = {
  url: string
  title: string
  viewport: { width: number; height: number; scrollY: number }
  elements: SnapshotElement[]
  textExcerpt: string
}

const tracker = new NetworkDevtoolsTracker()
const watchedTabs = new Set<number>()
type ActingState = { answer: PageDialog['answer']; dialogs: PageDialog[]; opening: Set<string> }

const acting = new Map<number, ActingState>()
/** Tabs a lock read for the step about to go out, and what the guard cannot watch there. */
const checkedTabs = new Map<number, { frames?: Money; opaque?: string }>()
const isolatedWorlds = new Map<number, { key: string; contextId: number }>()
let cdpEventHooked = false

function sendCdp<T = Record<string, unknown>>(
  tabId: number,
  method: string,
  params?: Record<string, unknown>,
): Promise<T> {
  return chrome.debugger.sendCommand<T>({ tabId }, method, params)
}

export function forgetCdpTab(tabId: number): void {
  watchedTabs.delete(tabId)
  isolatedWorlds.delete(tabId)
  tracker.forget(tabId)
}

/** Answers a page dialog opened by the current action, so the page and the action can go on. */
function onDialog(tabId: number, params: Record<string, unknown> | undefined): void {
  const current = acting.get(tabId)

  if (!current) return
  const type = String(params?.type ?? '')
  const answer = type === 'alert' || type === 'beforeunload' ? 'accept' : current.answer

  current.dialogs.push({ type, message: String(params?.message ?? '').slice(0, 500), answer })
  void sendCdp(tabId, 'Page.handleJavaScriptDialog', { accept: answer === 'accept' }).catch(
    () => {},
  )
}

async function ensureWatched(tabId: number, check?: AttachmentCheck): Promise<void> {
  if (!isAttached(tabId)) forgetCdpTab(tabId)
  await attachDebugger(tabId, check)
  check?.signal.throwIfAborted()
  if (!cdpEventHooked && chrome.debugger?.onEvent) {
    cdpEventHooked = true
    chrome.debugger.onEvent.addListener((source, method, params) => {
      if (source.tabId === undefined) return
      tracker.onCdpEvent(source.tabId, method, params)
      onDownloadEvent(source.tabId, method, params)
      if (method === 'Page.javascriptDialogOpening') onDialog(source.tabId, params)
      if (method === 'Page.windowOpen') {
        acting.get(source.tabId)?.opening.add(String(params?.url ?? ''))
      }
    })
  }
  if (watchedTabs.has(tabId)) return
  watchedTabs.add(tabId)
  const configure = async (method: string, params?: Record<string, unknown>) => {
    check?.signal.throwIfAborted()
    await sendCdp(tabId, method, params).catch(() => {
      if (method === 'Network.enable') watchedTabs.delete(tabId)
    })
  }

  try {
    await configure('Network.enable', {
      maxTotalBufferSize: 10_000_000,
      maxResourceBufferSize: 1_000_000,
    })
    await configure('Runtime.enable')
    await configure('Log.enable')
    await configure('Page.enable')
    // A tab behind others does not draw, and mouse input there would wait for a frame that never comes.
    await configure('Emulation.setFocusEmulationEnabled', { enabled: true })
  } catch (error) {
    watchedTabs.delete(tabId)
    throw error
  }
}

async function topFrame(tabId: number) {
  const { frameTree } = await sendCdp<{
    frameTree: { frame: { id: string; loaderId: string; url: string; urlFragment?: string } }
  }>(tabId, 'Page.getFrameTree')

  return frameTree.frame
}

async function getIsolatedContext(tabId: number): Promise<number> {
  const frame = await topFrame(tabId)
  const key = `${frame.id}:${frame.loaderId}`
  const cached = isolatedWorlds.get(tabId)

  if (cached?.key === key) return cached.contextId
  const { executionContextId } = await sendCdp<{ executionContextId: number }>(
    tabId,
    'Page.createIsolatedWorld',
    { frameId: frame.id, worldName: 'MexericaIsolated', grantUniveralAccess: false },
  )

  isolatedWorlds.set(tabId, { key, contextId: executionContextId })

  return executionContextId
}

async function evalInIsolated<T>(tabId: number, expression: string): Promise<T> {
  const contextId = await getIsolatedContext(tabId)
  const res = await sendCdp<{ result?: { value?: T }; exceptionDetails?: { text?: string } }>(
    tabId,
    'Runtime.evaluate',
    { expression, contextId, returnByValue: true, awaitPromise: true },
  )

  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.text ?? 'Page evaluation failed')
  }

  return res.result?.value as T
}

const SNAPSHOT_SCRIPT = `(() => {
  const SENS = /(pass(word|wd)?|secret|token|otp|totp|2fa|cvv|cvc|card|pin\\b)/i;
  const AUTO = new Set(['current-password','new-password','one-time-code','cc-number','cc-csc','cc-exp']);
  const isSens = (el) => {
    const t = (el.getAttribute('type') || '').toLowerCase();
    if (t === 'password' || t === 'hidden') return true;
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (ac && ac.split(/\\s+/).some(x => AUTO.has(x))) return true;
    const meta = [el.getAttribute('name'), el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].filter(Boolean).join(' ');
    return Boolean(meta && SENS.test(meta));
  };
  const map = new Map();
  const nodes = document.querySelectorAll('a[href],button,input,textarea,select,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="checkbox"],[role="switch"],[contenteditable="true"]');
  const elements = [];
  let idx = 0;
  for (const el of nodes) {
    if (elements.length >= 150) break;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    if (r.bottom < 0 || r.top > window.innerHeight * 1.4) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') continue;
    idx++;
    const ref = 'e' + idx;
    map.set(ref, el);
    const sensitive = isSens(el);
    const tag = el.tagName.toLowerCase();
    const label = (el.getAttribute('aria-label') || ${SHOWN_NAME}(el) || el.getAttribute('placeholder') || (sensitive || el.matches('textarea,[contenteditable="true"]') ? '' : el.textContent) || el.getAttribute('name') || '').replace(/\\s+/g, ' ').trim().slice(0, 120);
    elements.push({
      ref,
      tag,
      ...(el.getAttribute('role') ? { role: el.getAttribute('role') } : {}),
      ...(el.getAttribute('type') ? { type: el.getAttribute('type') } : {}),
      text: sensitive ? ('[SENSITIVE FIELD] ' + label).trim() : label,
      ...(sensitive ? { sensitive: true } : {}),
      rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
    });
  }
  globalThis.__mexericaRefs = map;
  const bodyText = (document.body?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 6000);
  return {
    url: location.href,
    title: document.title || location.host,
    viewport: { width: window.innerWidth, height: window.innerHeight, scrollY: Math.round(window.scrollY) },
    elements,
    textExcerpt: bodyText,
  };
})()`

export async function lookTab(tabId: number): Promise<TabSnapshot> {
  await ensureWatched(tabId)

  return evalInIsolated<TabSnapshot>(tabId, SNAPSHOT_SCRIPT)
}

/** Whether the last reading was of another document, so its refs no longer name anything. */
export async function isUnreadPage(tabId: number): Promise<boolean> {
  return evalInIsolated<boolean>(tabId, '!globalThis.__mexericaRefs').catch(() => true)
}

export async function captureTabScreenshot(
  tabId: number,
  check: AttachmentCheck,
  deadline: AbortSignal,
) {
  const changed = new AbortController()
  const signal = AbortSignal.any([check.signal, deadline, changed.signal])
  const failure = () => new Error('This page could not be read.')
  const off = onDebuggerDetach((id) => {
    if (id === tabId) changed.abort(failure())
  })
  let frame: Awaited<ReturnType<typeof topFrame>> | undefined
  const watch = (source: CaptureSource, method: string, params?: Record<string, unknown>) => {
    if (source.tabId !== tabId || source.sessionId !== undefined || !frame || !params) return
    if (
      (method === 'Page.frameStartedLoading' || method === 'Page.navigatedWithinDocument') &&
      params.frameId === frame.id
    )
      changed.abort(failure())
  }

  chrome.debugger.onEvent.addListener(watch)
  try {
    signal.throwIfAborted()
    await untilCaptureEnds(ensureWatched(tabId, { ...check, signal }), signal)
    const tab = await untilCaptureEnds(chrome.tabs.get(tabId), signal)

    if (!tab.url || tab.pendingUrl) throw failure()
    frame = await untilCaptureEnds(topFrame(tabId), signal)
    if (`${frame.url}${frame.urlFragment ?? ''}` !== tab.url) throw failure()
    const expected = frame
    const attachment = debuggerAttachment(tabId)
    const confirm = async () => {
      if (
        signal.aborted ||
        !attachment ||
        debuggerAttachment(tabId) !== attachment ||
        !(await untilCaptureEnds(check.mayUse(), signal))
      )
        return false
      signal.throwIfAborted()
      const [next, nextTab] = await untilCaptureEnds(
        Promise.all([topFrame(tabId), chrome.tabs.get(tabId)]),
        signal,
      )

      return (
        !signal.aborted &&
        debuggerAttachment(tabId) === attachment &&
        !nextTab.pendingUrl &&
        nextTab.url === tab.url &&
        expected.id === next.id &&
        expected.loaderId === next.loaderId &&
        expected.url === next.url &&
        expected.urlFragment === next.urlFragment
      )
    }
    const capture = (quality: number) => {
      signal.throwIfAborted()

      return tab.active
        ? captureActiveTab(tabId, quality, signal)
        : captureSurface(tabId, quality, signal, deadline)
    }
    const first = await capture(72)
    const data = first.length <= 2_600_000 ? first : await capture(42)
    if (!data || data.length > 2_600_000 || !(await confirm())) throw failure()
    signal.throwIfAborted()

    return { data, url: tab.url, title: tab.title, confirm }
  } finally {
    off()
    chrome.debugger.onEvent.removeListener(watch)
  }
}

async function captureActiveTab(tabId: number, quality: number, signal: AbortSignal) {
  const attachment = debuggerAttachment(tabId)
  let pending = true
  const command = sendCdp<{ data: string }>(tabId, 'Page.captureScreenshot', {
    format: 'jpeg',
    quality,
  }).finally(() => {
    pending = false
  })
  try {
    const { data } = await untilCaptureEnds(command, signal)

    return data
  } catch (error) {
    if (pending && attachment && debuggerAttachment(tabId) === attachment) {
      void detachDebugger(tabId, true).catch(() => {})
    }
    throw error
  }
}

async function resolveTargetPoint(
  tabId: number,
  target: ActionTarget,
): Promise<{ x: number; y: number; sensitive: boolean }> {
  if ('x' in target) {
    const x = Number(target.x)
    const y = Number(target.y)

    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error('Target coordinates must be finite numbers')
    }
    const check = await evalInIsolated<{ sensitive: boolean }>(
      tabId,
      `(() => {
        const el = document.elementFromPoint(${Math.round(x)}, ${Math.round(y)});
        if (!el) return { sensitive: false };
        const t = (el.getAttribute('type') || '').toLowerCase();
        const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
        const meta = [el.getAttribute('name'), el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].filter(Boolean).join(' ');
        const sens = t === 'password' || /current-password|new-password|one-time-code|cc-/.test(ac) || /(pass(word|wd)?|secret|otp|2fa|cvv|cvc|card|pin\\b)/i.test(meta);
        return { sensitive: sens };
      })()`,
    )

    return { x, y, sensitive: Boolean(check?.sensitive) }
  }
  const deadline = Date.now() + COVERED_WAIT_MS
  let res = await locateRef(tabId, target.ref)

  while (res?.covered && Date.now() < deadline) {
    await sleep(100)
    res = await locateRef(tabId, target.ref)
  }
  if (!res?.ok || res.x === undefined || res.y === undefined) {
    throw new Error(res?.error ?? 'Target element not found')
  }

  return { x: res.x, y: res.y, sensitive: Boolean(res.sensitive) }
}

type LocatedRef = {
  ok: boolean
  covered?: boolean
  x?: number
  y?: number
  sensitive?: boolean
  error?: string
}

function locateRef(tabId: number, ref: string): Promise<LocatedRef> {
  return evalInIsolated<LocatedRef>(
    tabId,
    `(() => {
      const el = globalThis.__mexericaRefs?.get(${JSON.stringify(ref)});
      if (!el || !el.isConnected) return { ok: false, error: 'Element ref is stale; run look again.' };
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const t = (el.getAttribute('type') || '').toLowerCase();
      const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
      const meta = [el.getAttribute('name'), el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].filter(Boolean).join(' ');
      const sens = t === 'password' || /current-password|new-password|one-time-code|cc-/.test(ac) || /(pass(word|wd)?|secret|otp|2fa|cvv|cvc|card|pin\\b)/i.test(meta);
      const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
      let hit = document.elementFromPoint(x, y);
      if (hit?.hasAttribute('data-mexerica-overlay')) {
        const overlay = hit;
        overlay.style.pointerEvents = 'none';
        setTimeout(() => { overlay.style.pointerEvents = ''; }, 1000);
        hit = document.elementFromPoint(x, y);
      }
      if (hit && !el.contains(hit) && !hit.contains(el) && hit.closest('label')?.control !== el) {
        const name = (hit.getAttribute('aria-label') || hit.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
        return { ok: false, covered: true, error: 'Another element covers the target and would get the click: <' + hit.tagName.toLowerCase() + '> "' + name + '". Close it or act on it first.' };
      }
      return { ok: true, x, y, sensitive: sens };
    })()`,
  )
}

const COVERED_WAIT_MS = 2000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function waitForSettle(tabId: number, maxMs = 4500): Promise<void> {
  const deadline = Date.now() + maxMs

  await sleep(180)
  while (Date.now() < deadline) {
    if (tracker.isQuiet(tabId, 420)) return
    await sleep(160)
  }
}

async function readPageState(
  tabId: number,
  ...watched: Parameters<typeof pageStateScript>
): Promise<PageState> {
  try {
    return await evalInIsolated<PageState>(tabId, pageStateScript(...watched))
  } catch {
    isolatedWorlds.delete(tabId)

    return evalInIsolated<PageState>(tabId, pageStateScript(...watched))
  }
}

/** Whether a field filled earlier still holds its text: a page may take it back a moment later. */
export async function stillHolds(tabId: number, field: Watched): Promise<boolean> {
  return readPageState(tabId, field, 'after').then(
    ({ held }) => held === true,
    () => false,
  )
}

async function focusIsSensitive(tabId: number): Promise<boolean> {
  return evalInIsolated<boolean>(
    tabId,
    `(() => {
      const el = document.activeElement;
      if (!el) return false;
      const meta = [el.getAttribute('name'), el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].filter(Boolean).join(' ');
      return el.type === 'password' || /current-password|new-password|one-time-code|cc-/.test(el.getAttribute('autocomplete') || '') || (el.matches('input,textarea') && /(pass(word|wd)?|secret|otp|2fa|cvv|cvc|card|pin\\b)/i.test(meta));
    })()`,
  )
}

/** Says which protected step an action would take, or null when it may just run. */
export async function lockForAction(
  tabId: number,
  action: BrowserAction,
): Promise<FoundLock | null> {
  if (sendsByKeys(action)) {
    const { url } = await chrome.tabs.get(tabId)

    return {
      kind: 'send',
      label: '',
      amounts: [],
      sends: { what: 'message', to: new URL(url ?? '').hostname },
    }
  }
  if (!needsFacts(action)) return null
  await ensureWatched(tabId)
  const facts = await evalInIsolated<ActionFacts>(tabId, readFactsScript(action))

  checkedTabs.set(tabId, {})
  const kind = actionLock(action, facts)

  if (!kind) {
    const sends = sendingOf(action, facts)

    return sends && { kind: 'send', label: facts.sentBy || facts.label, amounts: [], sends }
  }
  if (kind === 'unseen') {
    const { pays, label } = await lookThere(tabId, action)

    checkedTabs.set(tabId, { opaque: label })

    return { kind, label, amounts: [], unverified: pays }
  }
  if (kind !== 'payment') return { kind, label: facts.label || facts.shown || '', amounts: [] }
  const frames = await framesMoney(tabId).catch(() => null)
  const page = await evalInIsolated<Money>(tabId, readMoneyScript)
  const amounts = amountsIn(`${page.text}\n${frames?.text ?? ''}\n${facts.label}`)
  // A total elsewhere on the page may be of something else than what this button charges.
  const linked = /\p{Nd}/u.test(facts.label) || namesTotal(facts.near ?? '')
  const readable = frames !== null && !facts.pieces && facts.label.length < 300
  const total =
    linked && readable ? finalTotal(facts.label, [...page.totals, ...frames.totals]) : null

  if (frames) checkedTabs.set(tabId, { frames })

  return {
    kind,
    label: facts.label || facts.shown || '',
    amounts,
    ...(total ? { total } : {}),
    unverified: isPayment(action, facts) && !total,
  }
}

async function lookThere(
  tabId: number,
  action: BrowserAction,
): Promise<{ pays: boolean; label: string }> {
  const { target } = action

  if (!target) return lookUnseen(tabId, null, action)
  if ('x' in target) return lookUnseen(tabId, { x: Number(target.x), y: Number(target.y) }, action)
  const at = await locateRef(tabId, target.ref)

  return !at.ok || at.x === undefined || at.y === undefined
    ? { pays: true, label: '' }
    : lookUnseen(tabId, { x: at.x, y: at.y }, action)
}

/**
 * Finds the tabs this step opened by the address the page asked for, since Chrome names the front
 * tab as the opener. When the step ran in a tab behind, the person's tab comes back to the front.
 */
async function claimOpenedTabs(
  current: ActingState,
  created: Set<number>,
  openedTabs: { tabId: number; url: string }[],
  frontTabId: number | undefined,
): Promise<void> {
  if (current.opening.size === 0) return
  for (const id of created) {
    const tab = await chrome.tabs.get(id).catch(() => null)
    const url = [tab?.url, tab?.pendingUrl].find((entry) => entry && current.opening.has(entry))

    if (!url) continue
    created.delete(id)
    openedTabs.push({ tabId: id, url })
    if (tab?.active && frontTabId !== undefined) {
      await chrome.tabs.update(frontTabId, { active: true }).catch(() => {})
    }
  }
}

const VISIBLE_EFFECT_MS = 400
/** In a batch the rest depends on this step, so a slow page gets longer to show it worked. */
const BATCH_EFFECT_MS = 2000
const LOADING_MS = 5000
const DOWNLOAD_WAIT_MS = 10_000
const UNOBSERVED = new Set<BrowserAction['kind']>(['hover', 'scroll', 'wait'])

/** Steps that never show a change, so having none to report says nothing about them. */
export const leavesNoTrace = (kind: BrowserAction['kind']) => UNOBSERVED.has(kind)

/** Runs an action and says what it changed on the page, so no second reading is needed to know. */
export async function performObservedAction(
  args: Parameters<typeof performTabAction>[0],
): Promise<ActionOutcome & { changes?: PageChanges; proof?: StepProof }> {
  const { tabId, action } = args

  if (UNOBSERVED.has(action.kind)) return performTabAction(args)
  await ensureWatched(tabId)
  const ref = action.target && 'ref' in action.target ? action.target.ref : undefined
  const writes = WRITES_FIELD.has(action.kind)
  const watched: Watched = {
    kind: action.kind,
    ...(ref ? { ref } : {}),
    ...(writes ? { sent: (action.kind === 'select' ? action.value : action.text) ?? '' } : {}),
  }
  const before = await readPageState(tabId, watched).catch(() => null)
  const startedAt = Date.now()
  const current: ActingState = {
    answer: action.dialog ?? 'dismiss',
    dialogs: [],
    opening: new Set(),
  }
  const created = new Set<number>()
  const openedTabs: { tabId: number; url: string }[] = []
  const onCreated = (tab: chrome.tabs.Tab) => {
    if (tab.id !== undefined) created.add(tab.id)
  }
  const acted = await chrome.tabs.get(tabId)
  const [inFront] = await chrome.tabs.query({ active: true, windowId: acted.windowId })

  acting.set(tabId, current)
  chrome.tabs.onCreated.addListener(onCreated)
  try {
    const outcome = await performTabAction(args)

    if (outcome.sensitiveBlocked || outcome.lock) return outcome
    const effectBy =
      Date.now() + (args.progress ? BATCH_EFFECT_MS : args.settle ? 0 : VISIBLE_EFFECT_MS)
    const loadedBy = startedAt + LOADING_MS

    for (;;) {
      await claimOpenedTabs(current, created, openedTabs, acted.active ? undefined : inFront?.id)
      const state = await readPageState(tabId, watched, 'after').catch(() => null)
      const ready = await evalInIsolated<string>(tabId, 'document.readyState').catch(
        () => 'loading',
      )
      const downloading = startedDownloads(tabId, startedAt)
      const loading = !state || ready === 'loading'
      const extra = { dialogs: current.dialogs, openedTabs }
      const changes = before && state ? describeChanges(before, state, extra) : undefined
      const noticed =
        downloading ||
        (state &&
          changes !== undefined &&
          ['confirmed', 'changed'].includes(proofOf(action, state, changes)))
      const opening = openedTabs.length < current.opening.size

      if ((loading && Date.now() < loadedBy) || ((opening || !noticed) && Date.now() < effectBy)) {
        await sleep(50)
        continue
      }
      const downloads = downloading
        ? await reportDownloads(new Set([tabId]), {
            since: startedAt,
            waitMs: DOWNLOAD_WAIT_MS,
          })
        : []

      if (!before || !state) return {}

      const seen = describeChanges(before, state, { ...extra, downloads })

      return { changes: seen, proof: proofOf(action, state, seen) }
    }
  } finally {
    chrome.tabs.onCreated.removeListener(onCreated)
    acting.delete(tabId)
  }
}

async function pressKey(tabId: number, name: string): Promise<void> {
  for (const event of keyEvents(name)) await sendCdp(tabId, 'Input.dispatchKeyEvent', event)
}

const CHANGED_BEFORE =
  'The page changed right before this step, so it was not sent. Look at the page again.'
const CHANGED_DURING =
  'The page changed while this step went out, so it was held back. Look at the page before going on.'

const verdictOf = (tabId: number) =>
  evalInIsolated<GuardVerdict | null>(tabId, verdictScript).catch(() => null)

/** Arms the guard. False when the frames, which it cannot watch, are no longer as they were read. */
async function guardStep(tabId: number, action: BrowserAction): Promise<boolean> {
  const seen = checkedTabs.get(tabId)

  await evalInIsolated(tabId, guardScript(action, seen !== undefined, seen?.opaque !== undefined))
  if (seen?.opaque !== undefined) {
    const { pays, label } = await lookThere(tabId, action)

    return !pays && label === seen.opaque
  }
  if (!seen?.frames) return true
  const now = await framesMoney(tabId).catch(() => null)

  return now !== null && sameMoney(seen.frames, now)
}

/** Presses and releases the mouse only on what was checked. False when the page never felt it. */
async function guardedClick(
  tabId: number,
  action: BrowserAction,
  at: { x: number; y: number },
): Promise<boolean> {
  const mouse = {
    ...at,
    button: action.kind === 'right_click' ? 'right' : 'left',
    clickCount: action.kind === 'double_click' ? 2 : 1,
  }

  try {
    if (!(await guardStep(tabId, action))) return false
    await sendCdp(tabId, 'Input.dispatchMouseEvent', { ...mouse, type: 'mousePressed' })
    const pressed = await verdictOf(tabId)
    // Let go away from where it was pressed, a button there does not take it as a click.
    const release = pressed === 'clear' ? mouse : { ...mouse, x: -1, y: -1 }

    await sendCdp(tabId, 'Input.dispatchMouseEvent', { ...release, type: 'mouseReleased' })
    if (pressed === 'blocked') return false
    // After the release no verdict is fine: the click may have led to another page.
    if (pressed !== 'clear' || (await verdictOf(tabId)) === 'blocked')
      throw new Error(CHANGED_DURING)

    return true
  } finally {
    checkedTabs.delete(tabId)
    await evalInIsolated(tabId, endGuardScript).catch(() => {})
  }
}

/** Presses a key only where it was checked. False when the page never felt it. */
async function guardedKey(tabId: number, action: BrowserAction): Promise<boolean> {
  const [down, up] = keyEvents(action.key ?? 'Enter')
  const { text, unmodifiedText, ...key } = down ?? {}

  try {
    if (!(await guardStep(tabId, action))) return false
    // The character is what activates a button, so it only goes once the key arrived where it should.
    await sendCdp(tabId, 'Input.dispatchKeyEvent', { ...key, type: 'rawKeyDown' })
    const pressed = await verdictOf(tabId)

    if (pressed === 'blocked') return false
    if (pressed !== 'clear') throw new Error(CHANGED_DURING)
    await sendCdp(tabId, 'Input.dispatchKeyEvent', { ...key, type: 'char', text, unmodifiedText })
    await sendCdp(tabId, 'Input.dispatchKeyEvent', up)

    return true
  } finally {
    checkedTabs.delete(tabId)
    await evalInIsolated(tabId, endGuardScript).catch(() => {})
  }
}

/** `lock`: nothing was sent, because the page now asks for a yes the person has not given. */
export type ActionOutcome = { sensitiveBlocked?: boolean; lock?: FoundLock }

export async function performTabAction(args: {
  tabId: number
  action: BrowserAction
  settle?: boolean
  onCursor?: (x: number, y: number, press?: boolean) => void
  /** Checked right before the input goes out: the page may have changed since the first check. */
  newLock: () => Promise<FoundLock | null>
  /** `sent` turns true right before the page can feel the step; a stop until then keeps it in. */
  progress?: { sent: boolean; stopped: () => boolean }
}): Promise<ActionOutcome> {
  const { tabId, action } = args
  const sending = () => {
    if (!args.progress) return
    if (args.progress.stopped()) throw new Error('Stopped by the person.')
    args.progress.sent = true
  }

  /** Nothing went out: the person is asked again when the page now needs it. */
  const notSent = async (): Promise<ActionOutcome> => {
    if (args.progress) args.progress.sent = false
    const lock = await args.newLock()

    if (lock) return { lock }
    throw new Error(CHANGED_BEFORE)
  }

  await ensureWatched(tabId)

  if (action.kind === 'open' || action.kind === 'navigate') {
    if (!action.url || !isWebUrl(action.url)) throw new Error('Valid http(s) url is required')
    sending()
    await chrome.tabs.update(tabId, { url: action.url })
    await waitForSettle(tabId, 5000)

    return {}
  }

  if (action.kind === 'back') {
    sending()
    await chrome.tabs.goBack(tabId)
    await waitForSettle(tabId, 3500)

    return {}
  }

  if (action.kind === 'wait') {
    const until = Date.now() + Math.min(10_000, Math.max(50, action.ms ?? 800))

    while (Date.now() < until && !args.progress?.stopped()) {
      await sleep(Math.min(100, until - Date.now()))
    }

    return {}
  }

  if (action.kind === 'scroll') {
    const px = action.pixels ?? 500
    const dx = action.direction === 'left' ? -px : action.direction === 'right' ? px : 0
    const dy =
      action.direction === 'up' ? -px : action.direction === 'down' || !action.direction ? px : 0

    sending()
    await sendCdp(tabId, 'Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: 400,
      y: 300,
      deltaX: dx,
      deltaY: dy,
    })
    if (args.settle) await waitForSettle(tabId, 1800)

    return {}
  }

  if (action.kind === 'press') {
    const lock = await args.newLock()

    if (lock) return { lock }
    sending()
    if (!needsFacts(action)) await pressKey(tabId, action.key ?? 'Enter')
    else if (!(await guardedKey(tabId, action))) return notSent()
    if (args.settle) await waitForSettle(tabId)

    return {}
  }

  if (action.kind === 'select') {
    if (!action.target || !('ref' in action.target)) throw new Error('select requires a target ref')
    const lock = await args.newLock()

    if (lock) return { lock }
    sending()
    const missing = await evalInIsolated<string | null>(
      tabId,
      `(() => {
        const el = globalThis.__mexericaRefs?.get(${JSON.stringify(action.target.ref)});
        if (!el || el.tagName !== 'SELECT') return 'Could not select option on target element';
        const wanted = ${JSON.stringify(action.value ?? '')};
        const options = [...el.options].filter((option) => !option.disabled && !option.parentElement.disabled);
        const option = options.find(({ value }) => value === wanted) ?? options.find(({ text }) => text.trim() === wanted.trim());
        if (!option && ${PROTECTED_FIELD}(el)) return 'This list has no such option.';
        if (!option) return 'This list has no such option. It has: ' + options.slice(0, 20).map(({ text }) => text.trim().slice(0, 40)).join(' | ');
        option.selected = true;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return null;
      })()`,
    )

    if (missing) {
      if (args.progress) args.progress.sent = false
      throw new Error(missing)
    }
    if (args.settle) await waitForSettle(tabId)

    return {}
  }

  if (
    action.kind === 'click' ||
    action.kind === 'double_click' ||
    action.kind === 'right_click' ||
    action.kind === 'hover'
  ) {
    if (!action.target) throw new Error(`${action.kind} requires target`)
    let pt = await resolveTargetPoint(tabId, action.target)

    if (action.kind === 'hover') sending()
    // The pointer arrives first: a page may change, move or cover the button under it.
    for (let moves = 1; ; moves++) {
      await sendCdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y })
      if (action.kind === 'hover') break
      const now = await resolveTargetPoint(tabId, action.target)

      if (now.x === pt.x && now.y === pt.y) break
      if (moves === 5) throw new Error('The target keeps moving. Look at the page again.')
      pt = now
    }
    const lock = action.kind === 'hover' ? null : await args.newLock()

    if (lock) return { lock }
    if (action.kind !== 'hover' && 'ref' in action.target) {
      // Something may have come over it while the lock was read, and that would get the click.
      const last = await locateRef(tabId, action.target.ref)

      if (!last.ok) throw new Error(last.error ?? 'Target element not found')
      if (last.x !== pt.x || last.y !== pt.y)
        throw new Error('The target moved. Look at the page again.')
    }
    args.onCursor?.(pt.x, pt.y, false)
    if (action.kind !== 'hover') {
      sending()

      args.onCursor?.(pt.x, pt.y, true)
      if (!(await guardedClick(tabId, action, { x: pt.x, y: pt.y }))) return notSent()
      args.onCursor?.(pt.x, pt.y, false)
    }
    if (args.settle) await waitForSettle(tabId)

    return {}
  }

  if (action.kind === 'fill' || action.kind === 'type') {
    if (action.target) {
      const pt = await resolveTargetPoint(tabId, action.target)

      if (pt.sensitive) return { sensitiveBlocked: true }
      const lock = await args.newLock()

      if (lock) return { lock }
      const now = await resolveTargetPoint(tabId, action.target)

      if (now.sensitive) return { sensitiveBlocked: true }
      args.onCursor?.(now.x, now.y, true)
      sending()
      if (!(await guardedClick(tabId, action, { x: now.x, y: now.y }))) return notSent()
      if (action.kind === 'fill' && 'ref' in action.target) {
        await evalInIsolated(
          tabId,
          `(() => {
            const el = globalThis.__mexericaRefs?.get(${JSON.stringify(action.target.ref)});
            if (el && 'select' in el && typeof el.select === 'function') el.select();
            else if (el?.isContentEditable) getSelection()?.selectAllChildren(el);
          })()`,
        )
        await pressKey(tabId, 'Backspace')
      }
    }
    if (!action.target) {
      if (await focusIsSensitive(tabId)) return { sensitiveBlocked: true }
      const lock = await args.newLock()

      if (lock) return { lock }
    }
    if (action.text) {
      sending()
      await sendCdp(tabId, 'Input.insertText', { text: action.text })
    }
    if (args.settle) await waitForSettle(tabId, 2000)

    return {}
  }

  throw new Error(`Unsupported action: ${action.kind}`)
}

export async function readTabDevtools(
  tabId: number,
  opts: { filter?: string; bodies?: boolean },
): Promise<{
  console: { at: number; level: string; text: string }[]
  requests: {
    method: string
    url: string
    type: string
    status: number | null
    mime?: string
    failed?: string
    body?: string
  }[]
}> {
  await ensureWatched(tabId)
  const initial = tracker.read(tabId, opts.filter)

  if (opts.bodies) {
    const candidates = initial.requests
      .filter((r) => DATA_RESOURCE_TYPES.has(r.type) && r.status !== null && !r.failed && !r.body)
      .filter((r) => !r.mime || /json|text|xml|javascript/i.test(r.mime))
      .slice(-10)

    for (const req of candidates) {
      const res = await sendCdp<{ body: string; base64Encoded: boolean }>(
        tabId,
        'Network.getResponseBody',
        { requestId: req.id },
      ).catch(() => null)

      if (res && !res.base64Encoded && res.body) {
        tracker.setBody(tabId, req.id, res.body)
      }
    }
  }
  const fresh = tracker.read(tabId, opts.filter)

  return {
    console: fresh.console.slice(-60),
    requests: fresh.requests.slice(-80).map((r) => ({
      method: r.method,
      url: r.url,
      type: r.type,
      status: r.status,
      ...(r.mime ? { mime: r.mime } : {}),
      ...(r.failed ? { failed: r.failed } : {}),
      ...(r.body ? { body: r.body } : {}),
    })),
  }
}
