// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { attachDebugger } from './debugger-hub'
import { keyEvents } from './keyboard'
import { DATA_RESOURCE_TYPES, NetworkDevtoolsTracker } from './network-devtools'
import { isWebUrl } from '../shared/protocol'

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

async function ensureWatched(tabId: number): Promise<void> {
  await attachDebugger(tabId)
  if (!cdpEventHooked && chrome.debugger?.onEvent) {
    cdpEventHooked = true
    chrome.debugger.onEvent.addListener((source, method, params) => {
      if (source.tabId !== undefined) tracker.onCdpEvent(source.tabId, method, params)
    })
  }
  if (watchedTabs.has(tabId)) return
  watchedTabs.add(tabId)
  await sendCdp(tabId, 'Network.enable', {
    maxTotalBufferSize: 10_000_000,
    maxResourceBufferSize: 1_000_000,
  }).catch(() => watchedTabs.delete(tabId))
  await sendCdp(tabId, 'Runtime.enable').catch(() => {})
  await sendCdp(tabId, 'Log.enable').catch(() => {})
  await sendCdp(tabId, 'Page.enable').catch(() => {})
}

async function getIsolatedContext(tabId: number): Promise<number> {
  const { frameTree } = await sendCdp<{ frameTree: { frame: { id: string; loaderId: string } } }>(
    tabId,
    'Page.getFrameTree',
  )
  const key = `${frameTree.frame.id}:${frameTree.frame.loaderId}`
  const cached = isolatedWorlds.get(tabId)

  if (cached?.key === key) return cached.contextId
  const { executionContextId } = await sendCdp<{ executionContextId: number }>(
    tabId,
    'Page.createIsolatedWorld',
    { frameId: frameTree.frame.id, worldName: 'MexericaIsolated', grantUniveralAccess: false },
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
  const SENS = /(pass(word|wd)?|secret|token|otp|totp|2fa|cvv|cvc|card|cpf|cnpj|pin\\b)/i;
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
    const label = (el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120);
    elements.push({
      ref,
      tag,
      ...(el.getAttribute('role') ? { role: el.getAttribute('role') } : {}),
      ...(el.getAttribute('type') ? { type: el.getAttribute('type') } : {}),
      text: sensitive ? '[SENSITIVE FIELD]' : label,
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

export async function captureTabScreenshot(tabId: number): Promise<string> {
  await ensureWatched(tabId)
  const first = await sendCdp<{ data: string }>(tabId, 'Page.captureScreenshot', {
    format: 'jpeg',
    quality: 72,
  })

  // Keep payload comfortably under the backend's 5 MiB result body limit.
  if (first.data.length <= 2_600_000) return first.data
  const smaller = await sendCdp<{ data: string }>(tabId, 'Page.captureScreenshot', {
    format: 'jpeg',
    quality: 42,
  })

  return smaller.data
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
  const res = await evalInIsolated<{
    ok: boolean
    x?: number
    y?: number
    sensitive?: boolean
    error?: string
  }>(
    tabId,
    `(() => {
      const el = globalThis.__mexericaRefs?.get(${JSON.stringify(target.ref)});
      if (!el || !el.isConnected) return { ok: false, error: 'Element ref is stale; run look again.' };
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const t = (el.getAttribute('type') || '').toLowerCase();
      const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
      const meta = [el.getAttribute('name'), el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')].filter(Boolean).join(' ');
      const sens = t === 'password' || /current-password|new-password|one-time-code|cc-/.test(ac) || /(pass(word|wd)?|secret|otp|2fa|cvv|cvc|card|pin\\b)/i.test(meta);
      return { ok: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), sensitive: sens };
    })()`,
  )

  if (!res?.ok || res.x === undefined || res.y === undefined) {
    throw new Error(res?.error ?? 'Target element not found')
  }

  return { x: res.x, y: res.y, sensitive: Boolean(res.sensitive) }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function waitForSettle(tabId: number, maxMs = 4500): Promise<void> {
  const deadline = Date.now() + maxMs

  await sleep(180)
  while (Date.now() < deadline) {
    if (tracker.isQuiet(tabId, 420)) return
    await sleep(160)
  }
}

async function pressKey(tabId: number, name: string): Promise<void> {
  for (const event of keyEvents(name)) await sendCdp(tabId, 'Input.dispatchKeyEvent', event)
}

export async function performTabAction(args: {
  tabId: number
  action: BrowserAction
  settle?: boolean
  onCursor?: (x: number, y: number, press?: boolean) => void
}): Promise<{ sensitiveBlocked?: boolean }> {
  const { tabId, action } = args

  await ensureWatched(tabId)

  if (action.kind === 'open' || action.kind === 'navigate') {
    if (!action.url || !isWebUrl(action.url)) throw new Error('Valid http(s) url is required')
    await chrome.tabs.update(tabId, { url: action.url })
    await waitForSettle(tabId, 5000)

    return {}
  }

  if (action.kind === 'back') {
    await chrome.tabs.goBack(tabId)
    await waitForSettle(tabId, 3500)

    return {}
  }

  if (action.kind === 'wait') {
    await sleep(Math.min(10_000, Math.max(50, action.ms ?? 800)))

    return {}
  }

  if (action.kind === 'scroll') {
    const px = action.pixels ?? 500
    const dx = action.direction === 'left' ? -px : action.direction === 'right' ? px : 0
    const dy =
      action.direction === 'up' ? -px : action.direction === 'down' || !action.direction ? px : 0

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
    await pressKey(tabId, action.key ?? 'Enter')
    if (args.settle) await waitForSettle(tabId)

    return {}
  }

  if (action.kind === 'select') {
    if (!action.target || !('ref' in action.target)) throw new Error('select requires a target ref')
    const ok = await evalInIsolated<boolean>(
      tabId,
      `(() => {
        const el = globalThis.__mexericaRefs?.get(${JSON.stringify(action.target.ref)});
        if (!el || el.tagName !== 'SELECT') return false;
        el.value = ${JSON.stringify(action.value ?? '')};
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`,
    )

    if (!ok) throw new Error('Could not select option on target element')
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
    const pt = await resolveTargetPoint(tabId, action.target)

    args.onCursor?.(pt.x, pt.y, false)
    await sendCdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y })
    if (action.kind !== 'hover') {
      const button = action.kind === 'right_click' ? 'right' : 'left'
      const clickCount = action.kind === 'double_click' ? 2 : 1

      args.onCursor?.(pt.x, pt.y, true)
      await sendCdp(tabId, 'Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: pt.x,
        y: pt.y,
        button,
        clickCount,
      })
      await sendCdp(tabId, 'Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: pt.x,
        y: pt.y,
        button,
        clickCount,
      })
      args.onCursor?.(pt.x, pt.y, false)
    }
    if (args.settle) await waitForSettle(tabId)

    return {}
  }

  if (action.kind === 'fill' || action.kind === 'type') {
    if (action.target) {
      const pt = await resolveTargetPoint(tabId, action.target)

      if (pt.sensitive) return { sensitiveBlocked: true }
      args.onCursor?.(pt.x, pt.y, true)
      await sendCdp(tabId, 'Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: pt.x,
        y: pt.y,
        button: 'left',
        clickCount: 1,
      })
      await sendCdp(tabId, 'Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: pt.x,
        y: pt.y,
        button: 'left',
        clickCount: 1,
      })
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
    if (action.text) {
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
