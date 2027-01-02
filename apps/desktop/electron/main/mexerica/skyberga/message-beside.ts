// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What goes with a message and is not in its field: a photo or a file waits beside it, as a preview.
// No app or site says so, so it is told by what the window shows around the field. In doubt it is
// not known, and then nobody is asked about a message they cannot see whole.
import {
  CONTROLS,
  DONE,
  GAP,
  HOLDERS,
  PHOTO,
  REACH,
  SIZE,
  apartAcross,
  apartDown,
  bottom,
  fileAfter,
  flat,
  isImage,
  isKind,
  isRow,
  isShape,
  isText,
  join,
  removes,
  right,
  says,
  treeOf,
  wordsOf,
} from './message-parts.ts'

import type { Around, Box, Part } from './message-parts.ts'

/** What the picture of the window shows there and no item accounts for. Null without a picture. */
type Drawn = { drawn: Box[] | null }
/** `names`: what goes too, as the window names it. Null when something does and it is not known what. */
export type Beside = { names: string[] | null; mark: string }

const isFile = (one: Part) =>
  (isText(one) || isImage(one)) && (!!fileAfter(wordsOf(one)) || isKind(wordsOf(one)))

/** A file, whatever else it says of it, or a picture with no more than its size or how far it is. */
function isFileRow(part: Part) {
  const all = flat(part)
  const texts = all.filter(isText).map(wordsOf)

  return (
    all.some(isFile) ||
    (all.some(isImage) && texts.every((text) => SIZE.test(text) || DONE.test(text)))
  )
}
/** Files one under the other: in a list of messages somebody also says something. */
function onlyFiles(part: Part): boolean {
  const rows = part.inside.filter(says)

  if (rows.length === 1 && HOLDERS.test(rows[0]!.role)) return onlyFiles(rows[0]!)
  if (!flat(part).some(isFile)) return false
  // The first line may be the title of the list.
  if (rows.some(({ role }) => HOLDERS.test(role)))
    return (isFileRow(rows[0]!) || rows.length > 1) && rows.slice(1).every(isFileRow)
  // With no group for each: a file, and no more than one line about it.
  const said = rows.filter((one) => isText(one) || isFile(one))

  return said.every((one, at) => isFile(one) || (at > 0 && isFile(said[at - 1]!)))
}
/** Something there can be taken away, and it is a picture or a file. */
const takesAway = (part: Part) =>
  flat(part).some(
    ({ inside }) =>
      inside.some((one) => removes(one) === 'named') &&
      inside.some((one) => isImage(one) || (isText(one) && !!fileAfter(wordsOf(one)))),
  )

/** The messages already there, one under the other, and not what is about to go. */
function isHistory(part: Part, next: Part | undefined) {
  if (!HOLDERS.test(part.role) || onlyFiles(part)) return false
  const rows = (one: Part) => one.inside.filter((row) => says(row))
  const piled = (one: Part): boolean => {
    const all = rows(one)

    if (all.length === 1 && HOLDERS.test(all[0]!.role)) return piled(all[0]!)

    return (
      all.length > 1 &&
      all.some((row, at) => at > 0 && apartDown(row, all[at - 1]!) >= 0) &&
      one.height > 2 * GAP
    )
  }

  if (flat(part).some((one) => removes(one) === 'named')) return false

  return piled(part) || (isRow(part) && isRow(next) && !piled(next))
}

/** The parts of the box where the message is written, going out from its field one way. */
function zone(pieces: Part[], start: Box) {
  const kept: Part[] = []
  let box = start
  let stop: Part | null = null
  let far = false

  for (const [at, piece] of pieces.entries()) {
    if (piece.width <= 0 || piece.height <= 0) continue
    if (isHistory(piece, pieces[at + 1])) {
      stop = piece
      break
    }
    if (apartDown(piece, box) > GAP || apartAcross(piece, box) > GAP) {
      stop = piece
      far = takesAway(piece)
      break
    }
    kept.push(piece)
    box = join(box, piece)
  }

  return { kept, box, stop, far }
}

/** On the line of the field there are its tools, and maybe the picture of who writes. */
const onRow = (part: Box, field: Box) => apartDown(part, field) < 0 && part.height <= GAP

export function besideOf({ field, items, whole, drawn }: Around & Drawn): Beside {
  const top = treeOf(items)
  const sides = [true, false].map((before) =>
    zone(
      top.filter((part) => part.before === before),
      field,
    ),
  )
  const box = sides.map((side) => side.box).reduce(join, field)
  const parts = sides
    .flatMap(({ kept }) => kept.flatMap(flat))
    .filter((part) => part.role !== 'AXStaticText' || isText(part))
  const names: string[] = []
  const used = new Set<Part>()
  let unknown = !whole || sides.some(({ far }) => far)

  for (const remover of parts) {
    const how = removes(remover)

    if (!how) continue
    const holder = parts.find(({ at }) => at === remover.parent)
    const mine = (one: Part) =>
      !used.has(one) && one !== remover && (isText(one) || isShape(one)) && !onRow(one, field)
    const alone = holder && flat(holder).filter(removes).length === 1
    const near = alone
      ? flat(holder).filter((one) => one !== holder && mine(one))
      : parts.filter(
          (one) =>
            mine(one) &&
            one.parent === remover.parent &&
            apartDown(one, remover) < 0 &&
            one.x < right(remover) &&
            !parts.some(
              (other) =>
                other !== remover &&
                other.parent === remover.parent &&
                removes(other) &&
                apartDown(other, remover) < 0 &&
                other.x >= one.x &&
                other.x < remover.x,
            ),
        )

    for (const one of near) used.add(one)
    const words = near
      .filter(isText)
      .map(wordsOf)
      .filter((text) => !SIZE.test(text))
    const file = [...near.map(wordsOf), wordsOf(remover)].map(fileAfter).find(Boolean)

    if (words.length) names.push(words.join(' · '))
    else if (file) names.push(file)
    else if (near.length) unknown = true
    else if (!onRow(remover, field)) {
      // It takes away something that the window does not tell of. A bar of tools has other buttons.
      const tools = parts.some(
        (one) => one !== remover && CONTROLS.test(one.role) && apartDown(one, remover) < 0,
      )

      if (!tools) unknown = true
    }
  }
  for (const part of parts) {
    if (used.has(part) || onRow(part, field)) continue
    const file = isText(part) || isShape(part) ? fileAfter(wordsOf(part)) : null

    if (file) {
      if (!names.includes(file)) names.push(file)
    } else if (isShape(part)) unknown = true
    else if (part.parent !== undefined && isText(part) && isKind(wordsOf(part))) {
      // "contrato final" over "PDF": the name has no ending, and the line under it says what it is.
      const card = parts.filter((one) => one.parent === part.parent && isText(one)).map(wordsOf)

      if (card.length > 1 && !card.some(fileAfter)) names.push(card.join(' · '))
    }
  }
  const past = sides.flatMap(({ stop }) => (stop ? [stop] : []))
  const hidden = (drawn ?? []).filter(
    (shape) =>
      Math.min(shape.width, shape.height) >= PHOTO &&
      apartDown(shape, box) <= GAP &&
      apartAcross(shape, box) <= 0 &&
      !past.some((part) => apartDown(shape, part) < 0 && apartAcross(shape, part) < 0),
  )

  if (hidden.length) unknown = true
  const sources = parts
    .filter((part) => part.source && !onRow(part, field))
    .map(({ source }) => source)

  return { names: unknown ? null : names, mark: JSON.stringify([unknown, names, sources]) }
}

/** Where to look for what no part of the window tells of, and the places of the parts that do. */
export function placesOf({ field, items }: Around, frame: Box) {
  const left = Math.ceil(frame.x)
  const top = Math.ceil(Math.max(frame.y, field.y - REACH))
  const end = Math.min(bottom(frame), bottom(field) + REACH)
  const known = [field, ...items.filter(({ role }) => !HOLDERS.test(role))]

  return {
    bounds: {
      x: left,
      y: top,
      width: Math.floor(right(frame)) - left,
      height: Math.floor(end) - top,
    },
    known: known.map(({ x, y, width, height }) => [x, y, width, height]),
  }
}
