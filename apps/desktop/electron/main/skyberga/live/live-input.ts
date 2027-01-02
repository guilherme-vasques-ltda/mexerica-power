// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { InputGuardOptions } from '../../mexerica/skyberga/input-guard.ts'

// A single native guard owns the event tap. Notify Live before publishing session changes.
export function createLiveInput() {
  const sink: { event?: InputGuardOptions['onEvent']; on?: () => boolean } = {}

  return {
    sink,
    attach: (options: InputGuardOptions): InputGuardOptions => {
      return {
        ...options,
        liveOn: () => sink.on?.() ?? false,
        onEvent(event, reason) {
          try {
            sink.event?.(event, reason)
          } finally {
            options.onEvent(event, reason)
          }
        },
      }
    },
  }
}
