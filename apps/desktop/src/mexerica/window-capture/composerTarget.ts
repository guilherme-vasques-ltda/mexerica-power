export type WindowCaptureInsert = {
  bytes?: Uint8Array | number[]
  text?: string
  count?: number
}

export type WindowCaptureTarget = {
  insert: (result: WindowCaptureInsert) => Promise<void> | void
  active: () => boolean
}

const targets = new Set<WindowCaptureTarget>()

export function registerWindowCaptureTarget(target: WindowCaptureTarget): () => void {
  targets.add(target)

  return () => {
    targets.delete(target)
  }
}

export function deliverWindowCapture(result: WindowCaptureInsert): Promise<void> {
  const all = [...targets]
  const target = all.findLast((item) => item.active()) ?? all.at(-1)

  return Promise.resolve(target?.insert(result))
}
