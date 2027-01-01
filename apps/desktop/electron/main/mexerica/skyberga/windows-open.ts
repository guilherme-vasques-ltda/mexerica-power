// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ordinaryOrigin } from './browser-page.ts'
import { sameSurface } from './surface-policy.ts'
import { watchFor } from './step-evidence.ts'

import type { CaptureAdmission, Surface } from './safety-gate.ts'

type Front = Surface & { focused: boolean }

export async function windowsOpened(
  url: string,
  before: Surface | null,
  signal: AbortSignal,
  probe: (signal: AbortSignal) => Promise<Front | null>,
  admit: () => CaptureAdmission,
) {
  const wanted = new URL(url).origin

  return (
    (await watchFor(
      async () => {
        const front = await probe(signal).catch(() => null)

        if (
          signal.aborted ||
          !front?.focused ||
          front.bundleId !== 'msedge' ||
          (before && sameSurface(before, front)) ||
          ordinaryOrigin(front.pages) !== wanted
        )
          return null
        const access = admit()

        return access.kind === 'allowed' && sameSurface(access.surface, front) ? true : null
      },
      signal,
      { watchMs: 12_000, pollMs: 200 },
    )) === true
  )
}
