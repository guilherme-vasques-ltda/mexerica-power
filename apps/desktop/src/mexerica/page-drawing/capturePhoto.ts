import { parseScroll, SCROLL_SCRIPT } from '../../lib/browserAnnotate'

import type { DrawingArea } from '../../lib/browserAnnotate'
import type { WebviewTag } from 'electron'

/** The visible area of a page, frozen. `width` and `height` are its size on screen. */
export type Photo = {
  id: string
  image: ArrayBuffer
  width: number
  height: number
  area: DrawingArea
}

// Leaves room for the strokes under the 5 MB a private review accepts.
const PHOTO_BYTES = 4 * 1024 * 1024
const SCROLL_WAIT = 1000

/** A page that hangs or lies only costs the scroll position. */
async function readScroll(view: WebviewTag) {
  const late = new Promise<undefined>((resolve) => {
    setTimeout(resolve, SCROLL_WAIT)
  })

  try {
    return parseScroll(await Promise.race([view.executeJavaScript(SCROLL_SCRIPT), late]))
  } catch {
    return undefined
  }
}

export async function capturePhoto(view: WebviewTag): Promise<Photo> {
  const zoom = view.getZoomFactor()
  let picture = await view.capturePage()

  if (picture.isEmpty() || view.getZoomFactor() !== zoom) throw new Error('Empty capture')
  const { width, height } = picture.getSize()
  let png = picture.toPNG()

  while (png.byteLength > PHOTO_BYTES) {
    picture = picture.resize({ width: Math.floor(picture.getSize().width * 0.75) })
    png = picture.toPNG()
  }

  return {
    id: `page-drawing:${crypto.randomUUID()}`,
    image: new Uint8Array(png).buffer,
    width,
    height,
    area: {
      width: Math.round(width / zoom),
      height: Math.round(height / zoom),
      scroll: await readScroll(view),
    },
  }
}
