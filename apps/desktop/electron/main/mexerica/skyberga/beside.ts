// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the row or the card of a button says, as the screen itself shows it: "Blue shirt · Bought on
// April 2" beside one of seven buttons called Cancel. In doubt it says nothing.
import { norm } from './named-alike.ts'

type Box = { x: number; y: number; width: number; height: number }
export type Part = {
  index: number
  parent_index: number | null
  role: string
  label?: string
  title?: string
  description?: string
  enabled?: boolean
  frame?: Box
}

const WHOLE = /^AX(?:Window|WebArea|Application|ScrollArea)$/u
const CARD = /^AX(?:Row|Cell|Group|Sheet|Popover|OutlineRow|Article|ListItem)$/u
/** The bar shows this much. */
const ROOM = 60

export const nameOf = ({ label, title, description }: Part) => label || title || description || ''

/** The other controls of this kind and name in the window, also those turned off. */
export const twinsOf = (nodes: readonly Part[], one: Part) =>
  nodes.filter(
    (node) => node !== one && node.role === one.role && norm(nameOf(node)) === norm(nameOf(one)),
  )

export function besideOf(nodes: readonly Part[], button: Part): string | null {
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  const above = (node: Part) =>
    node.parent_index === null ? undefined : byIndex.get(node.parent_index)
  const holds = (outer: Part, node: Part) => {
    for (let at: Part | undefined = node, n = 0; at && n < 64; at = above(at), n++)
      if (at === outer) return true

    return false
  }
  const twins = twinsOf(nodes, button)
  const textsIn = (outer: Part) =>
    nodes
      .filter((node) => node.role === 'AXStaticText' && holds(outer, node) && !holds(button, node))
      .flatMap((node) => nameOf(node).trim() || [])
  let card: Part | null = null

  for (let at = above(button); at && !WHOLE.test(at.role); at = above(at)) {
    if (twins.some((twin) => holds(at!, twin))) break
    card = at
    // With no other like it, the nearest row or card with any text is enough.
    if (!twins.length && CARD.test(at.role) && textsIn(at).length) break
  }
  if (card && (twins.length || CARD.test(card.role))) {
    const texts = textsIn(card)

    // Cut, a list of several things would name the first of them, whichever this one is for.
    if (texts.length) return twins.length || texts.length === 1 || fits(texts) ? shown(texts) : null
  }

  return twins.length ? flat(nodes, button, twins, textsIn) : null
}

/**
 * Some browsers leave out the boxes of a page, and the cards come as one run of texts and buttons.
 * The space on the page tells whether each button ends its card or begins it.
 */
function flat(
  nodes: readonly Part[],
  button: Part,
  twins: readonly Part[],
  textsIn: (outer: Part) => string[],
): string | null {
  if (twins.some((twin) => twin.parent_index !== button.parent_index)) return null
  const buttons = new Set([button, ...twins])
  const items = nodes.filter(
    (node) =>
      node.parent_index === button.parent_index &&
      node.frame &&
      (buttons.has(node) || textsIn(node).length > 0),
  )
  const runs: Part[][] = [[]]

  for (const item of items)
    if (buttons.has(item)) runs.push([])
    else runs.at(-1)!.push(item)
  const order = items.filter((item) => buttons.has(item))

  if (order.length !== buttons.size) return null
  const gap = (a?: Part, b?: Part) =>
    a?.frame && b?.frame ? Math.max(0, b.frame.y - a.frame.y - a.frame.height) : null
  const votes = order.flatMap((one, at) => {
    const before = gap(runs[at]!.at(-1), one)
    const after = gap(one, runs[at + 1]![0])

    if (before === null || after === null) return []

    return before * 1.5 < after ? ['ends'] : after * 1.5 < before ? ['begins'] : ['']
  })
  const [way] = votes

  if (!way || votes.some((vote) => vote !== way)) return null
  const ends = way === 'ends'
  const cards = order.map((_, at) => runs[ends ? at : at + 1]!)
  // The first one may have the heading of the page before it, and the last one its end after it.
  const size = Math.min(...cards.map((run) => run.length))

  if (!size) return null
  const run = cards[order.indexOf(button)]!

  return shown((ends ? run.slice(-size) : run.slice(0, size)).flatMap(textsIn))
}

const lineOf = (texts: readonly string[]) =>
  [...new Set(texts)]
    .join(' · ')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ')
    .trim()
const fits = (texts: readonly string[]) => Array.from(lineOf(texts)).length <= ROOM

/** One line for the bar. Cut, it still starts as the card does. */
export function shown(texts: readonly string[]): string | null {
  const line = lineOf(texts)
  const all = Array.from(line)

  return !line ? null : all.length <= ROOM ? line : all.slice(0, ROOM - 1).join('') + '…'
}
