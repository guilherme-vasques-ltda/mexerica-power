import { allowedWebUrl, evaluateBrowserTarget } from '../electron/mexerica/cua-browser-policy.ts'

import { chrome } from './chrome-api.ts'

import type { BrowserPolicy, ChromeTool } from '../src/mexerica/chrome-agent/contract.ts'
import type { Frame } from './chrome-api.ts'

export const permissionPattern = (origin: string): string => {
  const url = new URL(origin)

  return `${url.protocol}//${url.hostname}/*`
}

export async function allowedNavigation(policy: BrowserPolicy, value: string): Promise<boolean> {
  const url = allowedWebUrl(policy, value)

  return Boolean(
    url && (await chrome.permissions.contains({ origins: [permissionPattern(url.origin)] })),
  )
}

export function frameChain(frames: Frame[], leaf: Frame): Frame[] | undefined {
  const tree = new Map(frames.map((frame) => [frame.frameId, frame]))
  const chain: Frame[] = []
  const seen = new Set<number>()
  let current = leaf

  while (true) {
    if (
      seen.has(current.frameId) ||
      !current.documentId ||
      current.documentLifecycle !== 'active' ||
      current.errorOccurred
    )
      return undefined
    seen.add(current.frameId)
    chain.unshift(current)
    if (current.frameId === 0) return current.parentFrameId === -1 ? chain : undefined
    const parent = tree.get(current.parentFrameId)

    if (!parent || current.parentDocumentId !== parent.documentId) return undefined
    current = parent
  }
}

export async function allowedFrame(
  policy: BrowserPolicy,
  frames: Frame[],
  frame: Frame,
  operation: ChromeTool,
): Promise<boolean> {
  const chain = frameChain(frames, frame)
  const top = chain?.[0]

  if (
    !chain ||
    !top ||
    !evaluateBrowserTarget(policy, {
      topLevelUrl: top.url,
      frameUrl: frame.url,
      documentId: frame.documentId,
      operation,
      ancestorUrls: chain.slice(1, -1).map((ancestor) => ancestor.url),
    }).allow
  )
    return false
  const allowed = await Promise.all(
    chain.map((ancestor) => allowedNavigation(policy, ancestor.url)),
  )

  return allowed.every(Boolean)
}
