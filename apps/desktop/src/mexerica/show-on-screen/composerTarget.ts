import type { AskResult, Destination } from './session'

export type ComposerTarget = {
  active: () => boolean
  /** The conversation this composer writes to, or null while it takes no message. */
  destination: () => Destination | null
  /** Sends the saved picture and its question to that conversation, leaving its draft alone. */
  ask: (key: string, path: string, text: string) => Promise<AskResult>
}

const targets = new Set<ComposerTarget>()

export function registerComposerTarget(target: ComposerTarget): () => void {
  targets.add(target)

  return () => {
    targets.delete(target)
  }
}

/** The composer on screen in the app's window, even while another app is in front. */
export function openComposer(): ComposerTarget | undefined {
  return [...targets].findLast((item) => item.active())
}
