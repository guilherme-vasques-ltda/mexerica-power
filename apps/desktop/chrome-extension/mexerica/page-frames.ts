import { webOrigin } from '../../electron/mexerica/cua-browser-policy.ts'
import { frameChain } from '../navigation.ts'

import type { Frame } from '../chrome-api.ts'

export function pageFrames(frames: Frame[], topDocument: string, origin: string) {
  const top = frames.find((frame) => frame.frameId === 0)

  if (
    !top ||
    top.documentId !== topDocument ||
    webOrigin(top.url)?.origin !== origin ||
    new Set(frames.map(({ frameId }) => frameId)).size !== frames.length
  )
    return { allowed: [], incomplete: true, otherSite: false }
  const allowed: Frame[] = []
  let otherSite = false
  let incomplete = false

  for (const frame of frames) {
    const chain = frameChain(frames, frame)

    if (!chain || chain[0]?.documentId !== topDocument) {
      incomplete = true
      continue
    }
    const sameOrigin = chain.every(({ url }) => webOrigin(url)?.origin === origin)

    if (!sameOrigin) {
      if (chain[0] && webOrigin(chain[0].url)?.origin === origin && webOrigin(frame.url))
        otherSite = true
      incomplete = true
      continue
    }
    allowed.push(frame)
  }

  return { allowed, incomplete, otherSite }
}
