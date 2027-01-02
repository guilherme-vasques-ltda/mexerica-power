// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isPointRegion } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { ActionIntent, OverlayTarget } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { createAxResolver, hasSurfaceIdentity } from './ax-resolver.ts'
import type { AxSnapshot } from './ax-resolver.ts'

import { AX_GEOMETRY_TTL_MS, isFreshGeometry } from './geometry.ts'
import { longReads, readArgs } from './driver-read.ts'
import { otherTab } from './step-tab.ts'
import { asksPassword } from './browser-content.ts'
import { ordinaryWebDestination } from './browser-page.ts'
import { headingLabels } from './windows-headings.ts'
import type { PageHeadings } from './windows-headings.ts'
import type { MessageProbe } from './step-draft.ts'
import { aimedArea, withinPointWindow } from './point-capture.ts'
import type { PointPinCapture } from './point-capture.ts'
import type { SurfaceIdentity, WindowAddress } from './safety-gate.ts'

import { decodeDriverAx } from './driver-ax.ts'
import type { Metadata } from './driver-ax.ts'

export { decodeDriverAx } from './driver-ax.ts'
export { windowSelector } from './window-selector.ts'

type WindowRead = Pick<ActionIntent, 'grant'> & {
  target: WindowAddress
  readFields?: boolean
  readWatch?: boolean
}
type WindowLook = Metadata | null | Promise<Metadata | null>
type DriverRead = (
  tool: 'get_window_state',
  args: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<unknown>

type WindowHeadings = (
  target: WindowAddress,
  expected: Metadata,
  signal: AbortSignal,
) => Promise<PageHeadings | null>

function sameHeadingPage(a: Metadata, b: Metadata | null) {
  return (
    b?.frontmost === true &&
    a.surfaceIdentity === b.surfaceIdentity &&
    a.startTime === b.startTime &&
    a.site === b.site &&
    !!a.stepTab?.startsWith('win32-edge:') &&
    a.stepTab === b.stepTab
  )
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
    | {
        probe?: MessageProbe
        readFields?: boolean
        readWatch?: boolean
        whole?: boolean
        headings?: WindowHeadings
      },
): Promise<AxSnapshot | null> {
  const surface = await frontmost()

  if (
    signal.aborted ||
    !surface?.frontmost ||
    !hasSurfaceIdentity(surface.surfaceIdentity) ||
    ('expectedIdentity' in only && only.expectedIdentity !== surface.surfaceIdentity)
  )
    return null
  const before = { ...surface, windowFrame: { ...surface.windowFrame } }
  // The sample may be taken anywhere during the RPC. Its start bounds its maximum age.
  const startedAt = monotonicNow()
  // Pointing keeps the short read, whose age counts from its start.
  const args = readArgs(target, session, 'whole' in only && !!only.whole)
  const result = await read('get_window_state', args, signal)
  const after = await frontmost()

  const snapshot =
    !signal.aborted &&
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
          'readWatch' in only && only.readWatch,
        )
      : null

  if (
    !snapshot ||
    !after ||
    !('headings' in only) ||
    !only.headings ||
    snapshot.cut ||
    snapshot.bundleId !== 'msedge' ||
    !snapshot.site ||
    !ordinaryWebDestination(snapshot.site) ||
    !sameHeadingPage(before, after) ||
    asksPassword(snapshot)
  )
    return snapshot
  const proof = await only.headings(target, after, signal)
  const latest = await frontmost()

  if (signal.aborted || !sameHeadingPage(after, latest)) return null

  return proof
    ? {
        ...snapshot,
        windowsHeadings: proof,
        pageText: [...new Set([...headingLabels(proof), ...(snapshot.pageText ?? [])])],
      }
    : snapshot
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
  headings?: WindowHeadings,
) {
  return longReads((intent: WindowRead, signal, probe: MessageProbe | undefined, whole) => {
    const look = () => frontmost(intent, signal)
    const { target, grant } = intent

    return readDriverWindow(read, look, target, grant.sessionId, signal, monotonicNow, {
      probe,
      readFields: intent.readFields && grant.mode !== 'show',
      readWatch: intent.readWatch && grant.mode === 'background',
      whole,
      headings: grant.mode === 'act' && intent.readFields ? headings : undefined,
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
