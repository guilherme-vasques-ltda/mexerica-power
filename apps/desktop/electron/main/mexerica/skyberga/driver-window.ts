// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 306] -- One reading of a window, from the call to its allowlisted fields. */
import { isPointRegion } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { ActionIntent, OverlayTarget } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { createAxResolver, hasSurfaceIdentity } from './ax-resolver.ts'
import type { AxSnapshot } from './ax-resolver.ts'

import { AX_GEOMETRY_TTL_MS, driverFrame, isFreshGeometry } from './geometry.ts'
import { readDisplayMessage } from './step-draft.ts'
import { documentText } from './document-text.ts'
import { longReads, readArgs } from './driver-read.ts'
import { showsPage } from './recipient.ts'
import { windowsPagePresentation } from './windows-ax.ts'
import { numbersShown } from './step-evidence.ts'
import { otherTab, tabOf } from './step-tab.ts'
import type { MessageProbe } from './step-draft.ts'
import { aimedArea, withinPointWindow } from './point-capture.ts'
import type { PointPinCapture } from './point-capture.ts'
import type { SurfaceIdentity, WindowAddress } from './safety-gate.ts'
type Metadata = Pick<
  AxSnapshot,
  | 'frontmost'
  | 'displayId'
  | 'scale'
  | 'windowFrame'
  | 'windowTitle'
  | 'site'
  | 'appName'
  | 'surfaceIdentity'
  | 'bundleId'
> & { startTime?: string; stepTab?: string }
export { windowSelector } from './window-selector.ts'

type WindowRead = Pick<ActionIntent, 'grant'> & { target: WindowAddress; readFields?: boolean }
type WindowLook = Metadata | null | Promise<Metadata | null>
type DriverRead = (
  tool: 'get_window_state',
  args: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<unknown>

const object = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
const integer = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

/** Decode only the allowlisted window fields. */
export function decodeDriverAx(
  value: unknown,
  target: WindowAddress,
  metadata: Metadata,
  observedAt: number,
  probe?: MessageProbe,
  readFields = false,
): AxSnapshot | null {
  const payload = object(value)
  const result = object(payload?.structuredContent) ?? payload

  if (
    !result ||
    !metadata.frontmost ||
    !hasSurfaceIdentity(metadata.surfaceIdentity) ||
    result.pid !== target.appPid ||
    result.window_id !== target.windowId ||
    typeof result.snapshot_id !== 'string' ||
    !/^[a-zA-Z0-9._:-]{1,128}$/.test(result.snapshot_id) ||
    !Array.isArray(result.elements) ||
    result.elements.length > 10_000 ||
    result.total_element_count !== result.elements.length
  )
    return null
  const snapshot = result.snapshot_id
  const nodes: AxSnapshot['nodes'][number][] = []
  /** Finder adds the icons of the desktop to its windows, held by nothing there. */
  const outside = new Set<number>()

  for (const value of result.elements) {
    const node = object(value)

    if (
      !node ||
      !integer(node.element_index) ||
      !integer(node.depth) ||
      typeof node.role !== 'string'
    )
      return null
    const secure =
      node.role === 'AXSecureTextField' ||
      node.subrole === 'AXSecureTextField' ||
      node.role.toLowerCase().includes('password')

    if (integer(node.parent_index) ? outside.has(node.parent_index) : node.depth > 0) {
      // A password whose place is unknown still refuses the window.
      if (secure) return null
      outside.add(node.element_index)
      continue
    }
    const entry = {
      index: node.element_index,
      parent_index: integer(node.parent_index) ? node.parent_index : null,
      role: secure ? 'AXSecureTextField' : node.role,
      depth: node.depth,
      frame: driverFrame(node.frame),
    }

    const text = readFields && !secure && documentText(node, entry, metadata)

    nodes.push(
      secure
        ? entry
        : {
            ...entry,
            ...(text && { text }),
            // Keep the full private semantic fields for B4. Display and export apply their own limits.
            label: str(node.label),
            title: str(node.title),
            description: str(node.description),
            enabled: node.enabled !== false,
            automation_id: str(node.automation_id),
            element_token:
              node.element_token === snapshot + ':' + String(node.element_index)
                ? node.element_token
                : undefined,
          },
    )
  }
  const { frontmost, displayId, scale, windowFrame, windowTitle, appName, surfaceIdentity } =
    metadata
  const tab = tabOf(metadata)
  const page = showsPage(metadata)
  const numbers = page ? '' : numbersShown(result.observations)
  const state = {
    ...(numbers && { numbers }),
    ...windowsPagePresentation(result, nodes, { browser: page, hasSite: Boolean(metadata.site) }),
    ...(metadata.bundleId ? { bundleId: metadata.bundleId } : {}),
    ...(metadata.site && { site: metadata.site }),
    ...(tab && { tab }),
    frontmost,
    observedAt,
    surfaceIdentity,
    displayId,
    scale,
    windowFrame,
    windowTitle,
    appName,
    nodes,
    pid: target.appPid,
    window_id: target.windowId,
    snapshot_id: snapshot,
    ...(result.truncated === true && { cut: true as const }),
  }

  if (probe) readDisplayMessage(state, result, probe)

  return state
}

async function readDriverWindow(
  read: DriverRead,
  frontmost: () => WindowLook,
  target: WindowAddress,
  session: string,
  signal: AbortSignal,
  monotonicNow: () => number,
  only:
    | { expectedIdentity: string; settled?: boolean }
    | { probe?: MessageProbe; readFields?: boolean; whole?: boolean },
): Promise<AxSnapshot | null> {
  const surface = await frontmost()
  const tracing = process.env.MEXERICA_SKYBERGA_PROOF_TRACE === '1'

  if (
    signal.aborted ||
    !surface?.frontmost ||
    !hasSurfaceIdentity(surface.surfaceIdentity) ||
    ('expectedIdentity' in only && only.expectedIdentity !== surface.surfaceIdentity)
  ) {
    if (tracing) console.info('[windows-proof] snapshot-before', !!surface, signal.aborted)
    return null
  }
  const before = { ...surface, windowFrame: { ...surface.windowFrame } }
  // The sample may be taken anywhere during the RPC. Its start bounds its maximum age.
  const startedAt = monotonicNow()
  // Pointing keeps the short read, whose age counts from its start.
  const args = readArgs(target, session, 'whole' in only && !!only.whole)
  const result = await read('get_window_state', args, signal)
  const after = await frontmost()

  const snapshot = !signal.aborted &&
    after?.frontmost &&
    before.surfaceIdentity === after.surfaceIdentity &&
    before.site === after.site &&
    // Another tab came in front during the reading, so nobody can say which one was read.
    !otherTab(before.stepTab, after.stepTab) &&
    before.displayId === after.displayId &&
    before.scale === after.scale &&
    before.windowFrame.x === after.windowFrame.x &&
    before.windowFrame.y === after.windowFrame.y &&
    before.windowFrame.width === after.windowFrame.width &&
    before.windowFrame.height === after.windowFrame.height
    ? decodeDriverAx(
        result,
        target,
        after,
        'expectedIdentity' in only && !only.settled ? startedAt : monotonicNow(),
        'probe' in only ? only.probe : undefined,
        'readFields' in only && only.readFields,
      )
    : null
  if (tracing && !snapshot)
    console.info('[windows-proof] snapshot-missed', {
      data: !!result,
      after: !!after,
      frame: !!after && after.windowFrame.x === before.windowFrame.x &&
        after.windowFrame.y === before.windowFrame.y &&
        after.windowFrame.width === before.windowFrame.width &&
        after.windowFrame.height === before.windowFrame.height,
      identity: before.surfaceIdentity === after?.surfaceIdentity,
      site: before.site === after?.site,
      aborted: signal.aborted,
    })

  return snapshot
}

/**
 * For acting. A slow app takes longer than the geometry lifetime to describe itself, so its age
 * counts from the end of the read: the window is compared on both sides of it, and the executor
 * matches the exact control again right before it writes.
 */
export function createDriverWindowObserver(
  read: DriverRead,
  frontmost: (window: WindowRead, signal: AbortSignal) => WindowLook,
  monotonicNow = () => performance.now(),
) {
  return longReads((intent: WindowRead, signal, probe: MessageProbe | undefined, whole) => {
    const look = () => frontmost(intent, signal)
    const { target, grant } = intent

    return readDriverWindow(read, look, target, grant.sessionId, signal, monotonicNow, {
      probe,
      readFields: intent.readFields && grant.mode !== 'show',
      whole,
    })
  })
}

/** The controller admits the surface before this AX-only locator runs and again before pixels. */
export function createDriverPointPinLocator(
  read: DriverRead,
  frontmost: (expected: SurfaceIdentity, signal: AbortSignal) => WindowLook,
  cursor: () => { x: number; y: number },
  monotonicNow = () => performance.now(),
): PointPinCapture['locate'] {
  const resolver = createAxResolver(async () => ({ ok: false, reason: 'offline' }))

  return async (grant, expected, region, signal, aim) => {
    const snapshot = await readDriverWindow(
      read,
      () => frontmost(expected, signal),
      expected,
      grant.sessionId,
      signal,
      monotonicNow,
      { expectedIdentity: expected.identity, settled: aim !== undefined },
    )

    if (!snapshot) return null
    const geometryExpiresAt = snapshot.observedAt + AX_GEOMETRY_TTL_MS

    if (!isFreshGeometry(geometryExpiresAt, monotonicNow())) return null
    const { windowFrame: windowBounds, appName } = snapshot

    const overlapsSecureField = (bounds: OverlayTarget['bounds']) =>
      snapshot.nodes.some(
        ({ role, frame }) =>
          role === 'AXSecureTextField' &&
          (!frame ||
            (frame.x < bounds.x + bounds.width &&
              frame.y < bounds.y + bounds.height &&
              frame.x + frame.width > bounds.x &&
              frame.y + frame.height > bounds.y)),
      )

    if (region) {
      if (
        !isPointRegion(region) ||
        !withinPointWindow(region, windowBounds) ||
        overlapsSecureField(region)
      )
        return null

      return { bounds: region, windowBounds, appName, elementLabel: '', geometryExpiresAt }
    }
    const at = aim && 'width' in aim ? null : (aim ?? cursor())
    const hit = at && resolver.point(snapshot, at)

    if (aim && !hit) {
      const bounds = aimedArea(aim, windowBounds)

      if (!bounds || overlapsSecureField(bounds)) return null

      return { bounds, windowBounds, appName, elementLabel: '', geometryExpiresAt }
    }

    if (!hit || !withinPointWindow(hit.target.bounds, windowBounds)) return null
    // A hit can contain a secure descendant even when the pointer itself is outside it.
    const bounds = hit.target.bounds

    if (overlapsSecureField(bounds)) return null

    return {
      bounds,
      windowBounds,
      appName,
      elementLabel: hit.target.semantic.redactedLabel,
      geometryExpiresAt,
    }
  }
}
