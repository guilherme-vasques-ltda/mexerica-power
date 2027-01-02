import type { Region } from '../../../shared/mexerica/show-on-screen'

export type Size = { width: number; height: number }
export type Point = { x: number; y: number }
export type Box = Point & Size

/** Smaller than this is a stray click, not an area. */
export const MIN_SIDE = 8
const STEP = 16

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), Math.max(max, 0))

export function boxBetween(from: Point, to: Point, screen: Size): Box {
  const [ax, bx] = [clamp(from.x, screen.width), clamp(to.x, screen.width)]
  const [ay, by] = [clamp(from.y, screen.height), clamp(to.y, screen.height)]

  return {
    x: Math.min(ax, bx),
    y: Math.min(ay, by),
    width: Math.abs(ax - bx),
    height: Math.abs(ay - by),
  }
}

export const isArea = (box: Box | null): box is Box =>
  box !== null && box.width >= MIN_SIDE && box.height >= MIN_SIDE

/** The arrow keys: the first press frames the middle, the next ones move it, Shift resizes it. */
export function boxFromKey(box: Box | null, key: string, resize: boolean, screen: Size): Box {
  if (!box)
    return {
      x: screen.width / 4,
      y: screen.height / 4,
      width: screen.width / 2,
      height: screen.height / 2,
    }
  const dx = key === 'ArrowLeft' ? -STEP : key === 'ArrowRight' ? STEP : 0
  const dy = key === 'ArrowUp' ? -STEP : key === 'ArrowDown' ? STEP : 0

  if (resize)
    return {
      ...box,
      width: Math.max(MIN_SIDE, clamp(box.width + dx, screen.width - box.x)),
      height: Math.max(MIN_SIDE, clamp(box.height + dy, screen.height - box.y)),
    }

  return {
    ...box,
    x: clamp(box.x + dx, screen.width - box.width),
    y: clamp(box.y + dy, screen.height - box.height),
  }
}

export const toRegion = (box: Box, screen: Size): Region => ({
  x: box.x / screen.width,
  y: box.y / screen.height,
  width: box.width / screen.width,
  height: box.height / screen.height,
})
