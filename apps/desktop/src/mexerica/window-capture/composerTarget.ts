import type { AskResult, Destination } from '../show-on-screen/session'

export type WindowCaptureInsert = {
  bytes?: Uint8Array | number[]
  text?: string
  count?: number
}

export type WindowCaptureTarget = {
  insert: (result: WindowCaptureInsert) => Promise<void> | void
  active: () => boolean
  /** The conversation this composer writes to, or null while it takes no message. */
  destination?: () => Destination | null
  /** Sends the saved picture and its question to that conversation, leaving its draft alone. */
  ask?: (key: string, path: string, text: string) => Promise<AskResult>
}

const targets = new Set<WindowCaptureTarget>()

export function registerWindowCaptureTarget(target: WindowCaptureTarget): () => void {
  targets.add(target)

  return () => {
    targets.delete(target)
  }
}

/** The composer on screen in the app's window, even while another app is in front. */
export function openComposer(): WindowCaptureTarget | undefined {
  return [...targets].findLast((item) => item.active())
}

export function deliverWindowCapture(result: WindowCaptureInsert): Promise<void> {
  const target = openComposer() ?? [...targets].at(-1)

  return Promise.resolve(target?.insert(result))
}
