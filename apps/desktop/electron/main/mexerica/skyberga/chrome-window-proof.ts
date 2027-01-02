import { randomBytes } from 'node:crypto'

import type { AxSnapshot, Node } from './ax-snapshot.ts'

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

type Snapshot = Pick<AxSnapshot, 'pid' | 'window_id' | 'frontmost' | 'cut'> & {
  nodes: readonly Pick<
    Node,
    'index' | 'parent_index' | 'role' | 'label' | 'description' | 'title'
  >[]
}
type Confirmed = ChromeDocument & { marker: string }

function inMainPage(snapshot: Snapshot, marker: string) {
  const seen = new Map<number, number>()
  let pages = 0
  let matches = 0

  for (const node of snapshot.nodes) {
    const parent = node.parent_index === null ? 0 : seen.get(node.parent_index)

    if (parent === undefined || seen.has(node.index)) return false
    const page = node.role === 'AXWebArea'
    const depth = parent + Number(page)

    seen.set(node.index, depth)
    if (page && depth === 1) pages++
    if ([node.label, node.description, node.title].includes(marker)) {
      if (page || depth !== 1) return false
      matches++
    }
  }

  return pages === 1 && matches === 1
}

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
    certify(now: WindowSample, snapshot: Snapshot, confirmed: Confirmed | null) {
      if (used) return null
      used = true
      if (
        clock() >= until ||
        !window.started ||
        window.pid !== now.pid ||
        window.started !== now.started ||
        window.windowId !== now.windowId ||
        !window.stepTab ||
        window.stepTab !== now.stepTab ||
        !snapshot.frontmost ||
        snapshot.cut ||
        snapshot.pid !== window.pid ||
        snapshot.window_id !== window.windowId ||
        confirmed?.marker !== marker ||
        confirmed.installation !== page.installation ||
        confirmed.windowId !== page.windowId ||
        confirmed.tabId !== page.tabId ||
        confirmed.documentId !== page.documentId ||
        confirmed.origin !== page.origin ||
        !inMainPage(snapshot, marker)
      )
        return null

      return { ...page, native: window }
    },
  }
}

type ChromeProofPort = {
  front: (signal: AbortSignal) => Promise<WindowSample | null>
  mark: (marker: string, signal: AbortSignal) => Promise<boolean>
  read: (window: WindowSample, signal: AbortSignal) => Promise<Snapshot | null>
  confirm: (marker: string, signal: AbortSignal) => Promise<Confirmed | null>
}

export async function proveChromePage(
  document: ChromeDocument,
  port: ChromeProofPort,
  signal: AbortSignal,
) {
  const expected = { ...document }
  const within = AbortSignal.any([signal, AbortSignal.timeout(PROOF_MS)])

  try {
    if (within.aborted) return null
    const before = await port.front(within)

    if (!before?.stepTab || within.aborted) return null
    const proof = chromeWindowProof(before, expected)

    if (!(await port.mark(proof.marker, within)) || within.aborted) return null
    const snapshot = await port.read(before, within)

    if (!snapshot || within.aborted) return null
    const confirmed = await port.confirm(proof.marker, within)

    if (!confirmed || within.aborted) return null
    const after = await port.front(within)

    return !within.aborted && after ? proof.certify(after, snapshot, confirmed) : null
  } catch {
    return null
  }
}
