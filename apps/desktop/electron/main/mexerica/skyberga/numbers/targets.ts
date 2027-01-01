// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which controls of one reading get a number, in what order, and what tells that they are still there.
import { createHash } from 'node:crypto'

import { members as windowMembers } from '../ax-resolver.ts'
import { endingOfLabel } from '../label-ending.ts'
import { paysNow } from '../pay-labels.ts'

import type { AxSnapshot, AxTarget } from '../ax-resolver.ts'

export const PAGE = 30

type Member = ReturnType<typeof windowMembers>[number]
type Box = { x: number; y: number; width: number; height: number }
export type Numbered = { identity: string; role: string; box: Box; target: AxTarget }

const CONTROLS = new Set(
  'Button TextField TextArea Link PopUpButton CheckBox RadioButton MenuButton ComboBox Slider DisclosureTriangle SearchField'
    .split(' ')
    .map((role) => `AX${role}`),
)
const SCROLLS = new Set(['AXScrollArea', 'AXWebArea'])
const FIELDS = new Set(['AXTextField', 'AXTextArea', 'AXSearchField', 'AXComboBox'])

/** A name a person can read. An identifier is not one: nobody knows what such a button does. */
const named = ({ node }: Member) => [node.label, node.title, node.description].some(Boolean)

/** A row of a sidebar or a list, and an icon in a folder, are pressed as a button is. */
function item({ node, ancestors }: Member) {
  if (ancestors.some(({ role }) => role === 'AXWebArea')) return false
  if (node.role === 'AXCell') return true

  return (node.role === 'AXImage' || node.role === 'AXGroup') && ancestors.at(-1)?.role === 'AXList'
}

/** A click in the middle of a row would land on a button of it that has no number of its own. */
const covered = (snapshot: AxSnapshot, { node, ax }: Member) =>
  snapshot.nodes.some(
    (other) =>
      other !== node &&
      CONTROLS.has(other.role) &&
      other.frame &&
      centerIn(ax.target.bounds, other.frame) &&
      area(other.frame) < area(ax.target.bounds),
  )

const centerIn = (box: Box, outer: Box) => {
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2

  return x >= outer.x && x < outer.x + outer.width && y >= outer.y && y < outer.y + outer.height
}

const within = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 2 &&
  inner.y >= outer.y - 2 &&
  inner.x + inner.width <= outer.x + outer.width + 2 &&
  inner.y + inner.height <= outer.y + outer.height + 2

const area = ({ width, height }: Box) => width * height

/** Only what the executor can press again: visible, and known by a name unless it is a field. */
export function numbered(snapshot: AxSnapshot): Numbered[] {
  const sheet = snapshot.nodes.findLast(({ role }) => role === 'AXSheet')
  const found = windowMembers(snapshot).filter((member) => {
    const { node, ancestors, ax } = member

    if (!CONTROLS.has(node.role) && (!item(member) || covered(snapshot, member))) return false
    if (!named(member) && !FIELDS.has(node.role)) return false
    if (sheet && !ancestors.some(({ index }) => index === sheet.index)) return false

    return ancestors.every(
      ({ role, frame }) => !SCROLLS.has(role) || !frame || centerIn(ax.target.bounds, frame),
    )
  })
  // A link around a button, or a cell around a link: one number, on the inner one.
  const inner = found.filter(({ ax }, at) =>
    found.every(({ ax: other }, n) => {
      if (n === at || !within(other.target.bounds, ax.target.bounds)) return true
      const smaller = area(other.target.bounds)
      const mine = area(ax.target.bounds)

      return smaller < mine * 0.5 || (smaller === mine && n < at)
    }),
  )
  const sorted = inner.map(({ node, ax }) => ({
    identity: ax.identity,
    role: node.role,
    box: ax.target.bounds,
    target: ax,
  }))

  sorted.sort((a, b) => a.box.y + a.box.height / 2 - (b.box.y + b.box.height / 2))
  const lines: Numbered[][] = []
  let bottom = -Infinity

  for (const one of sorted) {
    const middle = one.box.y + one.box.height / 2

    if (middle > bottom) {
      lines.push([])
      bottom = one.box.y + Math.min(one.box.height, 40)
    }
    lines.at(-1)?.push(one)
  }

  return lines.flatMap((line) => line.toSorted((a, b) => a.box.x - b.box.x))
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

const CARD_MAX = 160
const same = (a: Numbered, b: Numbered) =>
  a.role === b.role &&
  a.target.target.semantic.redactedLabel === b.target.target.semantic.redactedLabel

/** It sends, deletes, approves or pays: what it does it to may be named above it. */
const weighs = ({ role, target }: Numbered) => {
  const label = target.target.semantic.redactedLabel

  return !!label && (endingOfLabel(label, role) !== null || paysNow(label, false))
}

/**
 * The words that tell a control from the others like it: on its line, and also above and below,
 * where a card has its name, when there are others like it (as far as the next of them) or when it
 * sends, deletes, approves or pays.
 */
function beside({ nodes }: AxSnapshot, one: Numbered, list: readonly Numbered[]) {
  const { y, height } = one.box
  const like = list.filter((other) => other !== one && same(other, one)).map(({ box }) => box)
  const above = like.map((box) => box.y + box.height).filter((end) => end <= y)
  const below = like.map((box) => box.y).filter((start) => start >= y + height)
  const card = like.length > 0 || weighs(one)
  const from = card ? Math.max(y - CARD_MAX, ...above) : y
  const to = card ? Math.min(y + height + CARD_MAX, ...below) : y + height

  return nodes.flatMap(({ role, label, title, description, text, frame }) => {
    const words = label || title || description || text

    return !FIELDS.has(role) && words && frame && frame.y < to && frame.y + frame.height > from
      ? [[words, frame.x, frame.y]]
      : []
  })
}

/**
 * Whether the window has the same controls in the same places, with the same words beside them: in a
 * list that scrolled by a row, "Open" is again where "Open" was.
 */
export const layout = (snapshot: AxSnapshot, list: readonly Numbered[]) =>
  digest(list.map((one) => [one.identity, beside(snapshot, one, list)]))

/** For the one about to be pressed: it and everything around it as when it got its number. */
export function stamp(snapshot: AxSnapshot, chosen: string) {
  const list = numbered(snapshot)
  const one = list.find(({ identity }) => identity === chosen)

  return one
    ? digest([list.map(({ identity }) => identity), chosen, beside(snapshot, one, list)])
    : null
}
