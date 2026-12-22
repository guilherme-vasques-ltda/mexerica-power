// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isPointRegion } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { ActionIntent, OverlayTarget } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { createAxResolver, hasSurfaceIdentity } from './ax-resolver.ts'
import type { AxSnapshot } from './ax-resolver.ts'

import { AX_GEOMETRY_TTL_MS, isFreshGeometry } from './geometry.ts'
import { withinPointWindow } from './point-capture.ts'
import type { PointPinCapture } from './point-capture.ts'
import type { SurfaceIdentity } from './safety-gate.ts'

type Metadata = Pick<
  AxSnapshot,
  | 'frontmost'
  | 'displayId'
  | 'scale'
  | 'windowFrame'
  | 'windowTitle'
  | 'appName'
  | 'surfaceIdentity'
  | 'bundleId'
>
export function windowSelector(
  metadata: Metadata & Pick<OverlayTarget, 'appPid' | 'windowId'>,
  snapshotId: string,
): OverlayTarget {
  const { appPid, windowId, displayId, scale, windowFrame, appName } = metadata

  return {
    appPid,
    windowId,
    displayId,
    scale,
    bounds: windowFrame,
    appName,
    redactedWindowTitle: null,
    snapshotId,
    semantic: {
      role: 'AXWindow',
      redactedLabel: '',
      hierarchy: [],
      relativeBounds: { x: 0, y: 0, width: 1, height: 1 },
    },
  }
}

/** Which window to read, and the session that reads it. An action intent already carries both. */
export type WindowRead = {
  grant: ActionIntent['grant']
  target: Pick<OverlayTarget, 'appPid' | 'windowId'>
}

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
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function frame(v: unknown): OverlayTarget['bounds'] | undefined {
  const box = object(v)

  return box &&
    number(box.x) &&
    number(box.y) &&
    number(box.w) &&
    number(box.h) &&
    box.w > 0 &&
    box.h > 0
    ? { x: box.x, y: box.y, width: box.w, height: box.h }
    : undefined
}

/** Decode the Spike's tree_format=elements. Keep only the allowlisted fields, including no observations. */
export function decodeDriverAx(
  value: unknown,
  target: Pick<OverlayTarget, 'appPid' | 'windowId'>,
  metadata: Metadata,
  observedAt: number,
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

  for (const value of result.elements) {
    const node = object(value)

    if (
      !node ||
      !integer(node.element_index) ||
      !integer(node.depth) ||
      typeof node.role !== 'string' ||
      (node.depth > 0 && !integer(node.parent_index))
    )
      return null
    const secure =
      node.role === 'AXSecureTextField' ||
      node.subrole === 'AXSecureTextField' ||
      node.role.toLowerCase().includes('password')
    const entry = {
      index: node.element_index,
      parent_index: integer(node.parent_index) ? node.parent_index : null,
      role: secure ? 'AXSecureTextField' : node.role,
      depth: node.depth,
      frame: frame(node.frame),
    }

    // Never even copy labels for secure controls. No AXValue, document observations or selection fields.
    nodes.push(
      secure
        ? entry
        : {
            ...entry,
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

  return {
    ...(metadata.bundleId ? { bundleId: metadata.bundleId } : {}),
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
  }
}

async function readDriverWindow(
  read: DriverRead,
  frontmost: () => Metadata | null,
  target: Pick<OverlayTarget, 'appPid' | 'windowId'>,
  session: string,
  signal: AbortSignal,
  monotonicNow: () => number,
  sampled: 'start' | 'end',
  expectedIdentity?: string,
): Promise<AxSnapshot | null> {
  const surface = frontmost()

  if (
    signal.aborted ||
    !surface?.frontmost ||
    !hasSurfaceIdentity(surface.surfaceIdentity) ||
    (expectedIdentity !== undefined && expectedIdentity !== surface.surfaceIdentity)
  )
    return null
  const before = { ...surface, windowFrame: { ...surface.windowFrame } }
  // The sample may be taken anywhere during the RPC. Its start bounds its maximum age.
  const startedAt = monotonicNow()
  const result = await read(
    'get_window_state',
    {
      pid: target.appPid,
      window_id: target.windowId,
      session,
      tree_format: 'elements',
      include_screenshot: false,
      include_accessibility_tree: true,
    },
    signal,
  )
  const after = frontmost()

  return !signal.aborted &&
    after?.frontmost &&
    before.surfaceIdentity === after.surfaceIdentity &&
    before.displayId === after.displayId &&
    before.scale === after.scale &&
    before.windowFrame.x === after.windowFrame.x &&
    before.windowFrame.y === after.windowFrame.y &&
    before.windowFrame.width === after.windowFrame.width &&
    before.windowFrame.height === after.windowFrame.height
    ? decodeDriverAx(result, target, after, sampled === 'start' ? startedAt : monotonicNow())
    : null
}

/**
 * For acting. A slow app takes longer than the geometry lifetime to describe itself, so its age
 * counts from the end of the read: the window is compared on both sides of it, and the executor
 * matches the exact control again right before it writes.
 */
export function createDriverWindowObserver(
  read: DriverRead,
  frontmost: (window: WindowRead) => Metadata | null,
  monotonicNow = () => performance.now(),
) {
  return (intent: WindowRead, signal: AbortSignal) =>
    readDriverWindow(
      read,
      () => frontmost(intent),
      intent.target,
      intent.grant.sessionId,
      signal,
      monotonicNow,
      'end',
    )
}

/** The controller admits the surface before this AX-only locator runs and again before pixels. */
export function createDriverPointPinLocator(
  read: DriverRead,
  frontmost: (expected: SurfaceIdentity) => Metadata | null,
  cursor: () => { x: number; y: number },
  monotonicNow = () => performance.now(),
): PointPinCapture['locate'] {
  const resolver = createAxResolver(async () => ({ ok: false, reason: 'offline' }))

  return async (grant, expected, region, signal) => {
    const snapshot = await readDriverWindow(
      read,
      () => frontmost(expected),
      expected,
      grant.sessionId,
      signal,
      monotonicNow,
      'start',
      expected.identity,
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
    const hit = resolver.point(snapshot, cursor())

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
