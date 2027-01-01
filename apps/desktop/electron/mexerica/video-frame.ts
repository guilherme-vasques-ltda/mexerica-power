import { BrowserWindow } from 'electron'

import { owner } from '../main/local-ipc-owner.ts'

import type { IpcMainInvokeEvent, Rectangle } from 'electron'

const LONGEST_SIDE = 1600

/** The asked area in window points, or null when it is malformed or leaves the window. */
export function frameArea(
  value: unknown,
  zoom: number,
  [windowWidth, windowHeight]: number[],
): Rectangle | null {
  if (!value || typeof value !== 'object') return null
  const { x, y, width, height } = value as Record<string, unknown>
  const sides = [x, y, width, height]

  if (!sides.every((side): side is number => typeof side === 'number' && Number.isFinite(side)))
    return null
  const [left, top, across, down] = sides
  // Whole points inside the picture, so its edge never brings in what is around it.
  const area = { x: Math.ceil(left * zoom), y: Math.ceil(top * zoom), width: 0, height: 0 }

  area.width = Math.floor((left + across) * zoom) - area.x
  area.height = Math.floor((top + down) * zoom) - area.y
  if (
    area.x < 0 ||
    area.y < 0 ||
    area.width < 1 ||
    area.height < 1 ||
    area.x + area.width > windowWidth ||
    area.y + area.height > windowHeight
  )
    return null

  return area
}

export const videoFrameChannels = {
  /** The video on screen in the asking window, which only the app's own page may ask for. */
  'mexerica:captureVideoFrame': async (event: IpcMainInvokeEvent, value: unknown) => {
    const contents = owner(event)
    const window = BrowserWindow.fromWebContents(contents)
    const area = window && frameArea(value, contents.getZoomFactor(), window.getContentSize())

    if (!area) throw new Error('Invalid video frame area')
    const image = await contents.capturePage(area)

    if (image.isEmpty()) throw new Error('No video frame')
    const { width, height } = image.getSize()

    if (Math.max(width, height) <= LONGEST_SIDE) return image.toPNG()

    return image.resize(width > height ? { width: LONGEST_SIDE } : { height: LONGEST_SIDE }).toPNG()
  },
}
