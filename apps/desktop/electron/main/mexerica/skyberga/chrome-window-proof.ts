import { randomBytes } from 'node:crypto'

type WindowSample = {
  pid: number
  started: string
  windowId: number
  stepTab: string
}
type ChromeDocument = {
  installation: string
  windowId: number
  tabId: number
  documentId: string
  origin: string
}

const PROOF_MS = 2000

export function chromeWindowProof(
  expected: WindowSample,
  document: ChromeDocument,
  clock = () => performance.now(),
) {
  const marker = randomBytes(24).toString('base64url')
  const until = clock() + PROOF_MS
  const window = { ...expected }
  const page = { ...document }
  let used = false

  return {
    marker,
    certify(now: WindowSample, webAreaLabels: readonly string[]) {
      if (used) return null
      used = true
      if (
        clock() >= until ||
        window.pid !== now.pid ||
        window.started !== now.started ||
        window.windowId !== now.windowId ||
        !window.stepTab ||
        window.stepTab !== now.stepTab ||
        webAreaLabels.filter((label) => label === marker).length !== 1
      )
        return null

      return { ...page, native: window }
    },
  }
}
