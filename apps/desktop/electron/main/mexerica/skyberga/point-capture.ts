// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  PointingSelection,
  PointPin,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { Surface, SurfaceIdentity } from './safety-gate.ts'
import type { Sample } from './surface-look.ts'

import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { isPointRegion, isPointingSelection } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { sameSurface } from './safety-gate.ts'
import type { CaptureAdmission } from './safety-gate.ts'
import type { PointAim, PointAt } from './pointing-wire.ts'
import type { createLiveCapture } from './capture-adapter.ts'

export type PointBounds = PointPin['bounds']
export type Recipient = { id: string; name: string }
export type Crop = { selection: PointingSelection; bytes: Uint8Array; seen?: Surface }
export type ConfirmCrop = (
  recipient: Recipient,
  bytes: Uint8Array,
  delivery: {
    grant: SkybergaGrant
    selectionId: string
    signal: AbortSignal
    expiresAt: number
    cropOnly?: true
  },
) => void | Promise<void>
export type CapturePointing = (
  recipient: Recipient,
  signal: AbortSignal,
  surface: SurfaceIdentity,
  aim?: PointAim,
) => Promise<Crop | null>
export type PointPinTarget = {
  bounds: PointBounds
  windowBounds: PointBounds
  appName: string
  elementLabel: string
  geometryExpiresAt: number
}

/** Main-only drawing deadlines, separate from the renderer snapshot and the crop lifetime. */
export type PointOverlayGeometry = {
  pins: readonly { pinId: string; expiresAt: number }[]
  dragExpiresAt?: number
}

/** Ports for the trusted window observer and the existing privacy-filtered crop adapter. */
export type PointPinCapture = {
  locate: (
    grant: SkybergaGrant,
    window: SurfaceIdentity,
    region: PointBounds | undefined,
    signal: AbortSignal,
    /** What the person clicked or dragged over. An item with no name of its own takes its surroundings. */
    aim?: PointAim,
  ) => Promise<PointPinTarget | null>
  /** Only capture the admitted window. Recheck authorize at the pixel-read boundary. */
  crop: (
    grant: SkybergaGrant,
    window: SurfaceIdentity,
    bounds: PointBounds,
    signal: AbortSignal,
    authorize: () => boolean,
  ) => Promise<Uint8Array | null>
}

export function withinPointWindow(bounds: PointBounds, window: PointBounds): boolean {
  return (
    bounds.x >= window.x &&
    bounds.y >= window.y &&
    bounds.x + bounds.width <= window.x + window.width &&
    bounds.y + bounds.height <= window.y + window.height
  )
}

const AROUND = { width: 360, height: 220 }

/** The part of `window` in an area, or around a point with nothing under it. */
export function aimedArea(aim: PointAim, window: PointBounds): PointBounds | null {
  const box =
    'width' in aim ? aim : { x: aim.x - AROUND.width / 2, y: aim.y - AROUND.height / 2, ...AROUND }
  const [x, width] = inside(box.x, box.width, window.x, window.width)
  const [y, height] = inside(box.y, box.height, window.y, window.height)

  return isPointRegion({ x, y, width, height }) ? { x, y, width, height } : null
}

/** The least side of a crop, as `isPointRegion` asks. */
const LEAST = 16

/** One side of an area kept in the window. A thin one at the edge moves in instead of being cut. */
function inside(at: number, size: number, from: number, total: number): [number, number] {
  const start = Math.max(at, from)
  const length = Math.min(at + size, from + total) - start

  if (length <= 0 || length >= LEAST || total < LEAST) return [start, length]

  return [Math.max(from, Math.min(start, from + total - LEAST)), LEAST]
}

export function createSingleCapture(options: {
  currentGrant: () => SkybergaGrant | null
  locate: PointPinCapture['locate']
  /** The window in front, looked at without holding the process. */
  look: (signal: AbortSignal) => Promise<Sample | null>
  metadata: (surface: SurfaceIdentity, seen: Sample) => { displayId: string; scale: number } | null
  /** Where the pointer is, for keys let go with no click. */
  cursor: () => PointAt
  checkCapture: (grant: SkybergaGrant, seen: Sample) => CaptureAdmission
  capture: (
    ...asked: Parameters<ReturnType<typeof createLiveCapture<Sample>>>
  ) => Promise<Uint8Array | null>
}): CapturePointing {
  return async (recipient, signal, expected, aim = options.cursor()) => {
    const grant = options.currentGrant()

    if (!grant || grant.conversationId !== recipient.id) return null
    if ('picked' in aim && aim.picked !== expected.identity) return null
    const target = await options.locate(grant, expected, undefined, signal, aim)

    if (!target) return null
    let seen = await options.look(signal)
    const metadata = seen && options.metadata(expected, seen)

    if (!seen || !metadata) return null
    const authorize = (surface: Sample) => {
      seen = surface
      const admission = options.checkCapture(grant, surface)

      return admission.kind === 'allowed' && sameSurface(admission.surface, expected)
    }
    const createdAt = Date.now()
    const bytes = await options.capture(seen, signal, authorize, target.bounds)

    if (!bytes) return null
    // The first look at an app takes longer than a second, so the place is checked, not the clock.
    if (!isDeepStrictEqual(seen.windowFrame, target.windowBounds)) {
      bytes.fill(0)

      return null
    }
    const selection = {
      windowId: expected.windowId,
      appPid: expected.appPid,
      displayId: metadata.displayId,
      scale: metadata.scale,
      bounds: target.bounds,
      createdAt,
      recipientName: recipient.name,
      selectionId: randomUUID(),
      cropPreviewRef: 'crop-' + randomUUID(),
      redactionCount: 0,
      ax: null,
      confirmation: 'pending',
    }

    if (isPointingSelection(selection)) return { bytes, selection, seen }
    bytes.fill(0)

    return null
  }
}
