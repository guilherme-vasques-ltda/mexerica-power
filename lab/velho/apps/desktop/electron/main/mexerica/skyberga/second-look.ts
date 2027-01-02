// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBrowserApp } from '../../../mexerica/own-desktop.ts'
import { ordinaryOrigin } from './browser-page.ts'
import { sameSurface } from './surface-policy.ts'

import type { CaptureAdmission, Surface } from './safety-gate.ts'

const WAKES_MS = 400

export async function secondLook(
  surface: () => Promise<Surface | null> | Surface | null,
  check: (seen: Surface) => CaptureAdmission,
  wakesMs = WAKES_MS,
): Promise<CaptureAdmission> {
  const front = await surface()
  const unavailable = { kind: 'comm_error' } as const

  if (!front) return unavailable
  const origin = ordinaryOrigin(front.pages)
  const browser = isBrowserApp({ bundleId: front.bundleId, name: front.appName })
  let admitted = check(front)

  for (let attempt = 1; attempt < 3; attempt++) {
    if (
      admitted.kind !== 'comm_error' &&
      !(attempt === 1 && browser && admitted.kind === 'policy_denied')
    )
      break
    await new Promise((resolve) => setTimeout(resolve, wakesMs))
    const now = await surface()

    if (!now || !sameSurface(front, now) || (origin && ordinaryOrigin(now.pages) !== origin))
      return admitted
    admitted = check(now)
  }

  return admitted.kind === 'allowed' && !sameSurface(front, admitted.surface)
    ? unavailable
    : admitted
}
