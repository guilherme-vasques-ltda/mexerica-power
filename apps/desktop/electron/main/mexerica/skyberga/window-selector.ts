import type { OverlayTarget } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import type { WindowAddress } from './safety-gate.ts'

type Metadata = Pick<
  AxSnapshot,
  'displayId' | 'scale' | 'windowFrame' | 'appName' | 'bundleId'
>

/** A whole window as the target of a request that names no control in it. */
export function windowSelector(
  metadata: Metadata & WindowAddress,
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
