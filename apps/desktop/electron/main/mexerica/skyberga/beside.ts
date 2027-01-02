// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the row or the card of a button says, as the screen itself shows it: "Blue shirt · Bought on
// April 2" beside one of seven buttons called Cancel. In doubt it says nothing.
import { norm } from './named-alike.ts'
import { born } from './readable-dates.ts'
import { redactKeepingReceipt } from './receipt-number.ts'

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

/** One reading of a window, by who is inside whom. */
function treeOf(nodes: readonly Part[]) {
  const known = trees.get(nodes)

  if (known) return known
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  const inside = new Map<number | null, Part[]>()
  const alike = new Map<string, Part[]>()
  const add = <K>(map: Map<K, Part[]>, key: K, node: Part) => {
    const list = map.get(key)

    if (list) list.push(node)
    else map.set(key, [node])
  }

  for (const node of nodes) {
    add(inside, node.parent_index, node)
    add(alike, kindOf(node), node)
  }
  const tree = {
    alike,
    within: (parent: number | null) => inside.get(parent) ?? [],
    above: (node: Part) =>
      node.parent_index === null ? undefined : byIndex.get(node.parent_index),
  }

  trees.set(nodes, tree)

  return tree
}
type Tree = {
  alike: ReadonlyMap<string, readonly Part[]>
  within: (parent: number | null) => readonly Part[]
  above: (node: Part) => Part | undefined
}
const trees = new WeakMap<readonly Part[], Tree>()
const kindOf = (node: Part) => `${node.role} ${norm(nameOf(node))}`

/** The other controls of this kind and name in the window, also those turned off. */
export const twinsOf = (nodes: readonly Part[], one: Part): readonly Part[] =>
  (treeOf(nodes).alike.get(kindOf(one)) ?? []).filter((node) => node !== one)

/** Everything inside this part, in order, without the button itself. */
function partsIn(tree: Tree, outer: Part, button: Part) {
  const found: Part[] = []
  const walk = (node: Part, depth: number) => {
    if (node === button || depth > 64) return
    found.push(node)
    for (const one of tree.within(node.index)) walk(one, depth + 1)
  }

  walk(outer, 0)

  return found
}

const textsOf = (parts: readonly Part[]) =>
  parts.flatMap((node) => (node.role === 'AXStaticText' && nameOf(node).trim()) || [])
const textsIn = (tree: Tree, outer: Part, button: Part) => textsOf(partsIn(tree, outer, button))

/** What is in the row or the card of a button, which holds no other button like it. */
function cardOf(nodes: readonly Part[], button: Part): readonly Part[] | null {
  const tree = treeOf(nodes)
  const twins = twinsOf(nodes, button)
  const around = new Set<Part>()

  for (const twin of twins)
    for (let at: Part | undefined = twin; at && !around.has(at); at = tree.above(at)) around.add(at)
  let card: Part | null = null

  for (let at = tree.above(button); at && !WHOLE.test(at.role); at = tree.above(at)) {
    if (around.has(at)) break
    card = at
    // With no other like it, the nearest row or card with any text is enough.
    if (!twins.length && CARD.test(at.role) && textsIn(tree, at, button).length) break
  }
  if (card && (twins.length || CARD.test(card.role))) {
    const parts = partsIn(tree, card, button)

    if (textsOf(parts).length) return parts
  }

  return twins.length ? flat(tree, button, twins) : null
}

export function besideOf(nodes: readonly Part[], button: Part): string | null {
  const card = cardOf(nodes, button)

  if (!card) return null
  const texts = textsOf(card)

  // Cut, a list of several things would name the first of them, whichever this one is for.
  return twinsOf(nodes, button).length || texts.length === 1 || fits(texts) ? shown(texts) : null
}

/** All that row or card says, letter by letter: a yes to order 410 is not one to order 411. */
export function rowOf(nodes: readonly Part[], button: Part): string | null {
  const card = cardOf(nodes, button)

  return (
    card && JSON.stringify(card.map(({ label, title, description }) => [label, title, description]))
  )
}

/**
 * Some browsers leave out the boxes of a page, and the cards come as one run of texts and buttons.
 * The space on the page tells whether each button ends its card or begins it.
 */
function flat(tree: Tree, button: Part, twins: readonly Part[]): readonly Part[] | null {
  if (twins.some((twin) => twin.parent_index !== button.parent_index)) return null
  const buttons = new Set([button, ...twins])
  const items = tree
    .within(button.parent_index)
    .filter((node) => node.frame && (buttons.has(node) || textsIn(tree, node, button).length > 0))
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

  return (ends ? run.slice(-size) : run.slice(0, size)).flatMap((node) =>
    partsIn(tree, node, button),
  )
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

/** Between the name of a control and what is beside it, in the names the Bot is given. */
const BESIDE = ' › '
const LISTED = /^AX(?:Cell|Row)$/u
const TOLD_APART = /^AX(?:Button|Link|MenuButton|PopUpButton|CheckBox|RadioButton)$/u

/** What is beside a control, when the window has others just like it and that tells it apart. */
const apartBy = (nodes: readonly Part[], node: Part) =>
  TOLD_APART.test(node.role) && nameOf(node) && twinsOf(nodes, node).length
    ? besideOf(nodes, node)
    : null

/** Which one it is, for the items of a list that say nothing: choosing one only shows what it is. */
const placeOf = (nodes: readonly Part[], node: Part) =>
  LISTED.test(node.role) && nameOf(node) && twinsOf(nodes, node).length
    ? String(treeOf(nodes).alike.get(kindOf(node))!.indexOf(node) + 1)
    : null

/** The name of one of several equal controls, as the Bot sees it: "Cancel › Blue shirt". */
export const withBeside = (name: string, beside: string | null) =>
  beside ? name + BESIDE + beside : name

type Called = { selector: { redactedLabel: string } | null; called?: string }
/**
 * The names the control of a step may go by, as written first. An arrow may be part of a name or
 * what the app added to it, and only a window says which (`called`): until then each one counts, and
 * what does more wins.
 */
export function namesOf({ selector, called }: Called): string[] {
  if (called !== undefined) return [called]
  const parts = (selector?.redactedLabel ?? '').split(BESIDE)

  return parts.map((_, at) => parts.slice(0, parts.length - at).join(BESIDE))
}

type Said = { nodes: readonly Part[]; windowTitle?: string; pageText?: readonly string[] }

/** Whether a window speaks of a day of birth. What is shown and what is compared both follow it. */
export const speaksOfBirth = ({ nodes, windowTitle = '', pageText = [] }: Said) =>
  born(windowTitle) || pageText.some(born) || nodes.some((node) => born(nameOf(node)))

const shownAs = (node: Part, birth: boolean) => norm(redactKeepingReceipt(nameOf(node), '', birth))

/** Those with this name, told apart by what is beside them. Null when the name does not say it. */
export function toldApart<T extends Part>(
  nodes: readonly T[],
  role: string,
  label: string,
  birth = false,
): T[] | null {
  const wanted = norm(label)
  const like = nodes.filter((node) => node.role === role)

  if (
    !label.includes(BESIDE) ||
    like.some(
      (node) =>
        shownAs(node, birth) === wanted ||
        [node.label, node.title, node.description].some((name) => !!name && norm(name) === wanted),
    )
  )
    return null

  return like.filter((node) => {
    const own = shownAs(node, birth)

    return (
      node.enabled !== false &&
      !!own &&
      wanted.startsWith(own) &&
      norm(withBeside(own, redactedBeside(nodes, node, birth))) === wanted
    )
  })
}

/**
 * The name of the control itself: whole when one is called just that, and without the rest when
 * the app added it. Null when this window does not say, or was not read to its end.
 */
export function calledIn(
  window: Said & { cut?: unknown },
  role: string,
  label: string,
): string | null {
  const { nodes, cut } = window
  const birth = speaksOfBirth(window)
  const told = toldApart(nodes, role, label, birth)

  if (!told)
    return nodes.some((node) => node.role === role && shownAs(node, birth) === norm(label))
      ? label
      : null
  const names = new Set(told.map((node) => redactKeepingReceipt(nameOf(node), '', birth)))

  return !cut && names.size === 1 ? [...names][0]! : null
}

export function redactedBeside(nodes: readonly Part[], node: Part, birth = false) {
  const beside = apartBy(nodes, node)

  if (!beside) return placeOf(nodes, node)

  return redactKeepingReceipt(beside, '', birth)
}
