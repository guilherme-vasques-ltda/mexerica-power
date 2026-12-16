// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { PointPin, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { SurfaceIdentity } from './safety-gate.ts'

import { randomUUID } from 'node:crypto'
import { isPointingSelection } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { isFreshGeometry } from './geometry.ts'
import { sameSurface } from './safety-gate.ts'
import type { CaptureAdmission } from './safety-gate.ts'
import type { SessionDependencies } from './session-controller.ts'
import type { createCaptureAdapter } from './capture-adapter.ts'

export type PointBounds = PointPin['bounds']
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

export function createSingleCapture(options: {
  currentGrant: () => SkybergaGrant | null
  locate: PointPinCapture['locate']
  metadata: (surface: SurfaceIdentity) => { displayId: string; scale: number } | null
  checkCapture: (grant: SkybergaGrant) => CaptureAdmission
  capture: ReturnType<typeof createCaptureAdapter>
}): SessionDependencies['capturePointing'] {
  return async (recipient, signal, expected) => {
    const grant = options.currentGrant()

    if (!grant || grant.conversationId !== recipient.id) return null
    const target = await options.locate(grant, expected, undefined, signal)
    const metadata = options.metadata(expected)

    if (!target || !metadata) return null
    const authorize = () => {
      const admission = options.checkCapture(grant)

      return (
        admission.kind === 'allowed' &&
        sameSurface(admission.surface, expected) &&
        isFreshGeometry(target.geometryExpiresAt, performance.now())
      )
    }
    const createdAt = Date.now()
    const bytes = await options.capture(expected, target.bounds, signal, authorize)

    if (!bytes) return null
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

    if (isPointingSelection(selection)) return { bytes, selection }
    bytes.fill(0)

    return null
  }
}
