// Between a deliverable's rendered text and the passages its comments hold (MEP-1306): the
// selection becomes an anchor, and an anchor found in the text becomes a range to highlight.
import {
  anchorAt,
  isAnchorable,
  locate,
} from '../../../../../../packages/comment-anchor/src/anchor.ts'

import type { CommentAnchor } from '../../../../../../packages/comment-anchor/src/anchor.ts'

type Piece = { node: Text; start: number }
type Flat = { text: string; pieces: Piece[] }

function flatten(root: Node): Flat {
  const walker = root.ownerDocument?.createTreeWalker(root, 4)
  const pieces: Piece[] = []
  let text = ''

  for (let node = walker?.nextNode(); node; node = walker?.nextNode()) {
    const value = node.nodeValue ?? ''

    pieces.push({ node: node as Text, start: text.length })
    text += value
  }

  return { text, pieces }
}

function offsetOf(flat: Flat, node: Node, offset: number): number | null {
  if (node.nodeType === 3) {
    const piece = flat.pieces.find((item) => item.node === node)

    return piece ? piece.start + offset : null
  }
  const child = node.childNodes[offset]
  const after = child ? flat.pieces.find((item) => child.contains(item.node)) : undefined

  if (after) return after.start
  const before = flat.pieces.filter((item) => node.contains(item.node)).at(-1)

  return before ? before.start + (before.node.nodeValue ?? '').length : null
}

/** The anchor of a selection inside `root`, or null when it is outside or holds no words. */
export function anchorOfSelection(root: Node, range: Range | null): CommentAnchor | null {
  if (!range || range.collapsed) return null
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
  const flat = flatten(root)
  const start = offsetOf(flat, range.startContainer, range.startOffset)
  const end = offsetOf(flat, range.endContainer, range.endOffset)

  if (start === null || end === null || end <= start) return null
  const anchor = anchorAt(flat.text, start, end)

  return isAnchorable(anchor.quote) ? anchor : null
}

function pointAt(flat: Flat, at: number, end: boolean): [Text, number] | null {
  const piece = flat.pieces.findLast((item) =>
    end
      ? item.start < at
      : item.start <= at && item.start + (item.node.nodeValue ?? '').length > at,
  )

  return piece ? [piece.node, at - piece.start] : null
}

/** Where an anchored passage is in `root` now, or null when it is gone. */
export function rangeOfAnchor(root: Node, anchor: CommentAnchor): Range | null {
  const flat = flatten(root)
  const found = locate(flat.text, anchor)
  const doc = root.ownerDocument

  if (!found || !doc) return null
  const start = pointAt(flat, found.start, false)
  const end = pointAt(flat, found.end, true)

  if (!start || !end) return null
  const range = doc.createRange()

  range.setStart(start[0], start[1])
  range.setEnd(end[0], end[1])

  return range
}
