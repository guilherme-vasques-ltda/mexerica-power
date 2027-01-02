import type { Rectangle } from 'electron'

type Size = { width: number; height: number }

export const hasSize = (size: Size) =>
  Boolean(size) && [size.width, size.height].every((side) => Number.isFinite(side) && side > 0)

/** Where a panel with no place of its own moves to for its content, or null to stay as it is. */
export function fitPanel(size: Size, now: Rectangle, area: Rectangle): Rectangle | null {
  if (![area.x, area.y, area.width, area.height].every(Number.isFinite)) return null
  const left = Math.ceil(area.x)
  const top = Math.ceil(area.y)
  const right = Math.floor(area.x + area.width)
  const bottom = Math.floor(area.y + area.height)

  if (!Number.isFinite(right) || !Number.isFinite(bottom) || right <= left || bottom <= top)
    return null

  const maxWidth = Math.min(480, Math.max(1, right - left - 16))
  const maxHeight = Math.max(1, bottom - top - 16)
  const width = Math.min(maxWidth, Math.max(320, Math.ceil(size.width)))
  const height = Math.min(maxHeight, Math.max(120, Math.ceil(size.height)))

  const x = Math.max(left, Math.min(now.x, right - width))
  const y = Math.max(top, Math.min(now.y, bottom - height))

  return x === now.x && y === now.y && width === now.width && height === now.height
    ? null
    : { x, y, width, height }
}
