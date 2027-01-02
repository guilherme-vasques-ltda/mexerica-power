// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The very button a press reaches, as one reading of the window shows it. The question before it is
// pressed says this, and the yes is good for this alone.
import { amountIn, amountsIn, isPart, showsTotal, totalIn } from './amount.ts'
import { besideOf, nameOf, rowOf, speaksOfBirth, toldApart, twinsOf } from './beside.ts'
import { books, finishesAs } from './booking-labels.ts'
import { asksCard } from './confirm-policy.ts'
import { standsIn } from './decision-client.ts'
import { leaves, mayPay } from './form-buttons.ts'
import { endingOfButton, targetIn } from './label-ending.ts'
import { endingOfItem } from './menu-ending.ts'
import { foldedItems, norm } from './named-alike.ts'
import { deletedBy, deletingNotice, noticeIn } from './notice-deletes.ts'
import { paysNow } from './pay-labels.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { HoldFor } from './hold.ts'
import type { Ending } from './label-ending.ts'

type Nodes = AxSnapshot['nodes']
type Node = Nodes[number]
type Window = Pick<AxSnapshot, 'nodes' | 'cut'> &
  Partial<Pick<AxSnapshot, 'windowTitle' | 'pageText'>>
export type Aim = {
  role: string
  name: string
  /** What its row or card says, as far as the bar has room. */
  beside: string | null
  /** All that row or card says. The yes is for it whole, and it is never shown or sent. */
  row: string | null
  /** The window was not read to its end: another button like this one may be there. */
  cut?: true
  ends: Ending['ends'] | null
  /** It books, orders or finishes on a page that asks for a card: it pays, whatever its name says. */
  charges?: true
  /** A button of such a page, or what is drawn as one, whose name does not say what it does: it may pay. */
  unsaid?: true
  /** What its notice says, when that speaks of deleting and the button goes on with it. */
  deletes?: string
  /** What its notice says, when that speaks of deleting and so does the button. */
  notice?: string
}
/** What the person said yes to. */
export type Agreed = { kind: HoldFor['kind']; aim: string | null }

const BUTTON = /^AX(?:Button|MenuItem|MenuButton|PopUpButton|Link)$/u
const center = ({ frame }: Node) =>
  frame && { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
const covers = ({ frame }: Node, at: ReturnType<typeof center>) =>
  !!frame &&
  !!at &&
  at.x >= frame.x &&
  at.y >= frame.y &&
  at.x < frame.x + frame.width &&
  at.y < frame.y + frame.height

/** The button itself, the one that has this part inside or the one drawn where the click lands. */
function reached(nodes: Nodes, node: Node): Node | null {
  const byIndex = new Map(nodes.map((one) => [one.index, one]))

  for (let at: Node | undefined = node, n = 0; at && n < 64; n++) {
    if (BUTTON.test(at.role)) return at
    at = at.parent_index === null ? undefined : byIndex.get(at.parent_index)
  }
  const point = center(node)

  const size = ({ frame }: Node) => (frame ? frame.width * frame.height : Infinity)

  // A card that is a link may have a button over it.
  return (
    nodes
      .filter((one) => BUTTON.test(one.role) && covers(one, point))
      .sort((a, b) => size(a) - size(b))[0] ?? null
  )
}

/** What a payment is for: its own card, when that says which or how much, or the total shown. */
function paidAt({ nodes, cut }: Window, button: Node) {
  const card = besideOf(nodes, button)

  if (card && (twinsOf(nodes, button).length || (amountsIn(card).length === 1 && !isPart(card))))
    return card

  return totalOf({ nodes, cut })
}

const textsOf = (nodes: Nodes) =>
  nodes.flatMap(({ label, title, description }) =>
    [label, title, description].flatMap((text) => text || []),
  )

/** The only total that the window shows. */
function totalOf({ nodes, cut }: Window) {
  if (cut) return null
  const totals = new Set(textsOf(nodes).flatMap((text) => totalIn(text) ?? []))

  return totals.size === 1 ? [...totals][0]! : null
}

/** A page that asks for a card, and the total it shows: what sends its form pays. */
export const checkoutIn = (window: Window) =>
  asksCard(window.nodes) ? { total: totalOf(window) } : null

/** What a press on this part of the window does. */
export function aimAt(window: Window, node: Node | undefined): Aim | null {
  if (!node) return null
  const { nodes } = window
  const at = reached(nodes, node) ?? node
  const ending = at.role === 'AXMenuItem' ? endingOfItem(nodes, at) : endingOfButton(at)
  const name = ending?.name ?? nameOf(at)
  const card = asksCard(nodes)
  const charges = (books(name) || finishesAs(at.role, name)) && card
  // Cut, the card may be in the part that was not read.
  const unread = !card && !!window.cut && finishesAs(at.role, name) && showsTotal(textsOf(nodes))
  const unsaid = ((card && mayPay(at.role, name)) || unread) && !charges && !ending
  const deletes = !ending && !charges && !unsaid ? deletedBy(window, at) : null
  const notice =
    ending?.ends === 'delete' && noticeIn(window)?.includes(at) ? deletingNotice(window) : null

  return {
    role: at.role,
    name,
    beside:
      charges || paysNow(name, false)
        ? amountIn(name)
          ? null
          : paidAt(window, at)
        : besideOf(nodes, at),
    row: deletes ?? rowOf(nodes, at),
    ...(window.cut && { cut: true as const }),
    ends: ending?.ends ?? null,
    ...(charges && { charges }),
    ...(unsaid && { unsaid }),
    ...(deletes && { deletes }),
    ...(notice && { notice }),
  }
}

/** What the notice in front says, when it speaks of deleting, and the buttons that go on with it. */
export function deletesIn(window: Window) {
  const says = deletingNotice(window)

  if (!says) return null
  const named = (noticeIn(window) ?? []).filter(
    (node) => node.role === 'AXButton' && node.enabled !== false && nameOf(node),
  )
  const buttons = named
    .map((node) => aimAt(window, node))
    .filter((aim): aim is Aim => !!aim && (!!aim.deletes || aim.ends === 'delete'))

  return {
    says,
    buttons,
    names: named.map(nameOf),
    /** Any other of its buttons only leaves it. */
    alone: named.every(
      (node) => leaves(nameOf(node)) || buttons.some(({ name }) => name === nameOf(node)),
    ),
  }
}

/** The control a step names, or `many` when the window has others just like it. */
export function aimFor(window: Window, role: string, label: string): Aim | 'many' | null {
  const wanted = norm(label)

  if (!wanted) return null
  const { nodes } = window
  const folded = foldedItems(nodes)
  const seen = nodes.filter(
    (node) => node.role === role && node.enabled !== false && !folded.has(node.index),
  )
  const names = ({ label: a, title, description }: Node) =>
    [a, title, description].flatMap((name) => (name ? norm(name) : []))
  const told = toldApart(nodes, role, label, speaksOfBirth(window))
  const exact = told ?? seen.filter((node) => names(node).includes(wanted))
  const stands = standsIn(wanted)
  const found =
    told || exact.length
      ? exact
      : seen.filter((node) => names(node).some((name) => stands(name, node)))

  const [one] = found

  // Told apart by its place alone, or cut short, when it may be there once more with the same row.
  const repeats =
    found.length > 1 ||
    (!!one && !!window.cut && twinsOf(nodes, one).length > 0) ||
    (!!one && !!told && !besideOf(nodes, one))

  return repeats ? 'many' : aimAt(window, one)
}

/** Who or what it is for, by the button itself or by what is beside it. */
export const aimedAt = (aim: Aim | null | undefined) =>
  aim ? (targetIn(aim.name) ?? aim.beside) : null

export const aimKey = (aim: Aim | null | undefined) =>
  aim ? JSON.stringify([aim.name, aim.beside, aim.row, aim.cut, aim.notice]) : null
