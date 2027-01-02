// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createBotInk } from './bot-ink.ts'
import { sameSurface } from './safety-gate.ts'
import { effectiveQuickSettings } from './settings-wire.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { desktopDriver } from './driver.ts'
import type { createOverlayHost } from './overlay-host.ts'
import type { createSkybergaRuntime } from './runtime.ts'
import type { Sample } from './surface-look.ts'

type Deps = {
  overlay: ReturnType<typeof createOverlayHost>
  runtime: ReturnType<typeof createSkybergaRuntime>
  driver: ReturnType<typeof desktopDriver>
  /** The window in front, without holding the process. */
  look: (signal: AbortSignal) => Promise<Sample | null>
  current: (grant: SkybergaGrant) => boolean
  blocked: () => boolean
  values: () => Parameters<typeof effectiveQuickSettings>[0]
}

/** The drawings of one session, over the window in front while it may be captured. */
export function createSessionInk({
  overlay,
  runtime,
  driver,
  look,
  current,
  blocked,
  values,
}: Deps) {
  const inkEnabled = (grant: SkybergaGrant) =>
    grant.mode !== 'background' &&
    !blocked() &&
    current(grant) &&
    effectiveQuickSettings(values()).ink

  const ink = createBotInk({
    overlay,
    enabled: inkEnabled,
    surface: async (grant) => {
      const signal = inkEnabled(grant) && runtime.controller.signalFor(grant)
      const seen = signal ? await look(signal) : null

      if (!seen || !inkEnabled(grant)) return null
      const snapshot = runtime.controller.snapshot(grant)

      if (!snapshot || !['idle', 'observing', 'error'].includes(snapshot.state)) return null
      const admitted = runtime.checkCapture(grant, seen)

      if (admitted.kind !== 'allowed') return null
      const metadata = driver.metadata(admitted.surface, seen)

      return metadata && sameSurface(admitted.surface, metadata)
        ? { ...admitted.surface, bounds: metadata.windowFrame, displayId: metadata.displayId }
        : null
    },
  })
  const off = runtime.controller.subscribe(({ state }) => {
    if (
      state === 'awaiting_approval' ||
      state === 'paused_human' ||
      state === 'confirming_crop' ||
      state === 'pointing' ||
      state === 'stopped'
    )
      void ink.clear('session')
  })

  return {
    ...ink,
    dispose() {
      off()

      return ink.dispose()
    },
  }
}
