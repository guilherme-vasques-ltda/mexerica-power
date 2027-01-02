// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which way a page goes to bring one of its controls into the window.
import type { AxSnapshot } from './ax-resolver.ts'

type Frame = AxSnapshot['windowFrame']
/** `gap`: how far it is. `left`: how much of the page is still to pass, where `gap` is a guess. */
export type Way = { way: 'up' | 'down'; gap: number; left?: number }

/** Whether the page brought it nearer than it was. */
export const nearer = (now: Way, before: Way) =>
  now.left === undefined || before.left === undefined
    ? now.gap < before.gap
    : now.left < before.left

/**
 * Chrome gives a text or a link out of view as a sliver at the edge of its page, wherever it really
 * is. How far it is goes by what the page has between what shows and the control: as much as that
 * would take at the rate of what shows.
 */
function pastEdge(page: AxSnapshot['nodes'], target: number, view: Frame): Way | undefined {
  const end = view.y + view.height
  const side = ({ frame }: AxSnapshot['nodes'][number]) => {
    if (!frame) return null
    const sliver = frame.height <= 1

    if (frame.y >= end || (sliver && frame.y + frame.height >= end)) return 'down'

    return frame.y + frame.height <= view.y || (sliver && frame.y <= view.y) ? 'up' : 'shown'
  }
  const at = page.findIndex(({ index }) => index === target)
  const way = page[at] ? side(page[at]) : null

  if (way !== 'up' && way !== 'down') return
  const left = (way === 'down' ? page.slice(0, at + 1) : page.slice(at)).filter(
    (node) => side(node) === way,
  ).length
  const shown = page.filter((node) => side(node) === 'shown').length

  return { way, left, gap: Math.ceil((left / Math.max(1, shown)) * view.height) }
}

/** `page`: what the page has, in order. Nothing when the control is in view, or too tall for it. */
export function wayTo(
  target: AxSnapshot['nodes'][number],
  page: AxSnapshot['nodes'],
  { y, height }: Frame,
): Way | undefined {
  const { frame } = target
  const area = page.find(({ role }) => role === 'AXWebArea')?.frame

  if (!frame || frame.height > height) return
  const below = frame.y + frame.height - y - height

  if (frame.y < y) return { way: 'up', gap: y - frame.y }
  if (below > 0) return { way: 'down', gap: below }

  return area && frame.height <= 1 ? pastEdge(page, target.index, area) : undefined
}
