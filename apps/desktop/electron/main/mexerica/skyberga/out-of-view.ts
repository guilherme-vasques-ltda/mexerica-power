// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which way a page goes to bring one of its controls into the window.
import type { AxSnapshot } from './ax-resolver.ts'

type Frame = AxSnapshot['windowFrame']
type Way = { way: 'up' | 'down'; gap: number }

/**
 * Chrome gives what is out of view as a sliver at the edge of its page, wherever it really is. How
 * far it is goes by what the page has between what shows and the control: as much as that would take
 * at the rate of what shows.
 */
function pastEdge(page: AxSnapshot['nodes'], target: number, view: Frame): Way | undefined {
  const edgeOf = ({ frame }: AxSnapshot['nodes'][number]) => {
    if (!frame || frame.height > 1) return null
    if (frame.y + frame.height >= view.y + view.height) return 'down'

    return frame.y <= view.y ? 'up' : null
  }
  const at = page.findIndex(({ index }) => index === target)
  const way = page[at] ? edgeOf(page[at]) : null

  if (!way) return
  const side = way === 'down' ? page.slice(0, at + 1) : page.slice(at)
  const between = side.filter((node) => edgeOf(node) === way).length
  const shown = page.filter(({ frame }) => frame && frame.height > 1).length

  return { way, gap: Math.ceil((between / Math.max(1, shown)) * view.height) }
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

  return area && pastEdge(page, target.index, area)
}
