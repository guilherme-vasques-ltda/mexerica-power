import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { isLiveCaption, liveCaptionText } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type { LiveCaption, LiveCaptionKind } from '../../../../../../packages/skyberga/src/v1.5.ts'

/**
 * The caption lines of the stream on the air, handed to whoever listens and never kept. A line
 * is published only while `onAir` says the grant is the stream's own.
 */
export function createCaptionHub(onAir: (grant: SkybergaGrant) => boolean) {
  const listeners = new Set<(value: LiveCaption) => void>()

  const publish = (grant: SkybergaGrant, kind: LiveCaptionKind, raw: unknown) => {
    const text = liveCaptionText(raw)
    const line = { sessionId: grant.sessionId, generation: grant.generation, kind, text }

    if (!text || !onAir(grant) || !isLiveCaption(line)) return false
    for (const listener of listeners) listener(line)

    return true
  }

  return {
    publish,
    /** What Live is doing right now, said by the part doing it, for the panel's step line. */
    step: (grant: SkybergaGrant, text: string) => publish(grant, 'step', text),
    subscribe: (listener: (caption: LiveCaption) => void) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    clear: () => listeners.clear(),
  }
}
