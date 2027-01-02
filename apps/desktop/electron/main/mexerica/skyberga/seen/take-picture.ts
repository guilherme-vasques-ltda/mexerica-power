// Takes the picture of the window of the request, and gives it a number only when the window was read
// the same before and after.
import { isDeepStrictEqual } from 'node:util'

import { withoutBrowserChanges } from '../browser-content.ts'
import { sameSurface } from '../surface-policy.ts'
import { placeOf } from '../window-view.ts'

import { pictureArea } from './picture-area.ts'

import type { Bounds, SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import type { AxSnapshot } from '../ax-resolver.ts'
import type { CaptureAdmission, WindowAddress } from '../safety-gate.ts'
import type { Sample } from '../surface-look.ts'
import type { createSeenPictures } from './pictures.ts'

export type SmallPicture = { data: string; width: number; height: number }
export type WindowRead = { snapshot: AxSnapshot; area: Bounds; content: string }
type Deps = {
  pictures: ReturnType<typeof createSeenPictures>
  checkCapture: (grant: SkybergaGrant, seen?: Sample) => CaptureAdmission
  /** The screen is locked, asleep or with another user of the computer. */
  away: () => boolean
  snapshot: (
    read: { grant: SkybergaGrant; target: WindowAddress },
    signal: AbortSignal,
  ) => Promise<AxSnapshot | null>
  look: (signal: AbortSignal) => Promise<Sample | null>
  capture: (
    seen: Sample,
    signal: AbortSignal,
    authorize: (surface: Sample) => boolean,
    bounds: Bounds,
  ) => Promise<Uint8Array | null>
  /** What the AI gets. Null when it does not fit. */
  shrink: (bytes: Uint8Array) => SmallPicture | null
}

/** Another tab has another address, title or page, and another picture at the place of the press. */
export const contentForPicture = (snapshot: AxSnapshot) =>
  placeOf(withoutBrowserChanges(snapshot, true))

/** The window in front with the part of it that may be in a picture. Null when none may. */
export function readForPicture(deps: Pick<Deps, 'checkCapture' | 'snapshot' | 'away'>) {
  return async (grant: SkybergaGrant, signal: AbortSignal): Promise<WindowRead | null> => {
    const admitted = deps.checkCapture(grant)
    const snapshot =
      admitted.kind === 'allowed'
        ? await deps.snapshot({ grant, target: admitted.surface }, signal)
        : null
    const area = snapshot && !signal.aborted && !deps.away() ? pictureArea(snapshot) : null

    if (!snapshot || !area) return null

    return { snapshot, area, content: contentForPicture(snapshot) }
  }
}

export function createTakePicture(deps: Deps) {
  const read = readForPicture(deps)

  return async (grant: SkybergaGrant, turnId: string, signal: AbortSignal) => {
    if (grant.mode !== 'act') return null
    const before = await read(grant, signal)
    const seen = before && (await deps.look(signal))

    if (!seen) return null
    const { area, content, snapshot } = before
    const window = {
      appPid: snapshot.pid,
      windowId: snapshot.window_id,
      identity: snapshot.surfaceIdentity,
    }
    const authorize = (surface: Sample) => {
      const admission = deps.checkCapture(grant, surface)

      return (
        admission.kind === 'allowed' &&
        sameSurface(admission.surface, window) &&
        isDeepStrictEqual(surface.windowFrame, snapshot.windowFrame)
      )
    }
    const bytes = await deps.capture(seen, signal, authorize, area)

    if (!bytes) return null
    const after = await read(grant, signal).catch(() => null)
    const same =
      !signal.aborted &&
      after?.content === content &&
      after.snapshot.tab === snapshot.tab &&
      isDeepStrictEqual(after.area, area)
    const image = same ? deps.shrink(bytes) : null

    if (!image) {
      bytes.fill(0)

      return null
    }

    return {
      id: deps.pictures.keep({ grant, turnId, content, tab: snapshot.tab, area, bytes }),
      image,
    }
  }
}
