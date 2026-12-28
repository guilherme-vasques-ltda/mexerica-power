// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createBotInk } from './bot-ink.ts'
import { sameSurface } from './safety-gate.ts'
import { effectiveQuickSettings } from './settings-wire.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { desktopDriver } from './driver.ts'
import type { createOverlayHost } from './overlay-host.ts'
import type { createSkybergaRuntime } from './runtime.ts'

type Deps = {
  overlay: ReturnType<typeof createOverlayHost>
  runtime: ReturnType<typeof createSkybergaRuntime>
  driver: ReturnType<typeof desktopDriver>
  current: (grant: SkybergaGrant) => boolean
  values: () => Parameters<typeof effectiveQuickSettings>[0]
}

/** The drawings of one session, over the window in front while it may be captured. */
export function createSessionInk({ overlay, runtime, driver, current, values }: Deps) {
  const inkEnabled = (grant: SkybergaGrant) =>
    grant.mode !== 'background' && current(grant) && effectiveQuickSettings(values()).ink

  return createBotInk({
    overlay,
    enabled: inkEnabled,
    surface: (grant) => {
      if (!inkEnabled(grant)) return null
      const snapshot = runtime.controller.snapshot(grant)

      if (!snapshot || !['idle', 'observing', 'error'].includes(snapshot.state)) return null
      const admitted = runtime.checkCapture(grant)

      if (admitted.kind !== 'allowed') return null
      const metadata = driver.metadata(admitted.surface)

      return metadata && sameSurface(admitted.surface, metadata)
        ? { ...admitted.surface, bounds: metadata.windowFrame, displayId: metadata.displayId }
        : null
    },
  })
}
