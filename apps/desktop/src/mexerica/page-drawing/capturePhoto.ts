import { parseScroll, SCROLL_SCRIPT } from '../../lib/browserAnnotate'
import { MAX_UPLOAD_IMAGE_BYTES } from '../image-annotation/flattenAnnotation'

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

// Five drawings share the 5 MB of a private review. The drawn image can come out much larger
// than the capture (24% to 130% measured), so this makes room without promising five fit.
const SHARED_PHOTO_BYTES = 700 * 1024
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

export async function capturePhoto(view: WebviewTag, shared: boolean): Promise<Photo> {
  // Outside a review only the image editor's own limit applies.
  const limit = shared ? SHARED_PHOTO_BYTES : MAX_UPLOAD_IMAGE_BYTES
  const zoom = view.getZoomFactor()
  let picture = await view.capturePage()

  // The size on screen: on a dense display the capture has more pixels than that.
  const { clientWidth: width, clientHeight: height } = view

  if (picture.isEmpty() || !width || view.getZoomFactor() !== zoom) throw new Error('Empty capture')
  let png = picture.toPNG()

  while (png.byteLength > limit) {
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
