// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What goes with a message and is not in its field: a photo or a file waits beside it, as a preview.
// No app or site says so, so it is told by what the window shows around the field. In doubt it is
// not known, and then nobody is asked about a message they cannot see whole.
import { careOf } from './careful-labels.ts'

type Box = { x: number; y: number; width: number; height: number }
export type AroundItem = Box & {
  parent?: number
  level: number
  before: boolean
  role: string
  subrole?: string
  name?: string
  text?: string
  /** A fingerprint of the address of a picture. */
  source?: string
}
export type Around = {
  field: Box
  items: AroundItem[]
  /** All that is near the field was read. */
  whole: boolean
}
/** What the picture of the window shows there and no item accounts for. Null without a picture. */
type Drawn = { drawn: Box[] | null }
/** `names`: what goes too, as the window names it. Null when something does and it is not known what. */
export type Beside = { names: string[] | null; mark: string }

/** How far apart the parts of one box for writing are. */
const GAP = 48
/** As far as the window is read around the field. */
const REACH = 420
/** Smaller than this it is an icon. */
const ICON = 24
/** A control is no taller than this: a bigger button shows something. */
const CONTROL = 44
const PHOTO = 40
const CONTROLS =
  /^AX(?:Button|MenuButton|PopUpButton|CheckBox|RadioButton|Slider|ScrollBar|Switch|DisclosureTriangle|MenuItem|Link)$/u
const HOLDERS =
  /^AX(?:Group|List|ScrollArea|Table|Outline|Row|Cell|Toolbar|LayoutArea|SplitGroup|Unknown)$/u
const FILES = new Set(
  `
  pdf doc docx xls xlsx ppt pptx txt csv rtf odt ods odp odg pages numbers key md json xml
  htm html zip rar 7z gz tgz tar dmg pkg exe apk jpg jpeg jpe png gif webp heic heif svg tif
  tiff bmp psd ai mp4 mov avi mkv webm m4v mp3 wav m4a ogg opus aac flac eml ics vcf
  `
    .trim()
    .split(/\s+/u),
)
const CROSS = /^[×✕✖✗✘⨯xX]$/u
const SIZE = /^[\d.,]+\s?(?:bytes|[kmgt]?i?b|[кмгт]?б|[kmgt]?o)$/iu

const right = (box: Box) => box.x + box.width
const bottom = (box: Box) => box.y + box.height
const between = (a: number, aEnd: number, b: number, bEnd: number) => Math.max(a - bEnd, b - aEnd)
const apartDown = (a: Box, b: Box) => between(a.y, bottom(a), b.y, bottom(b))
const apartAcross = (a: Box, b: Box) => between(a.x, right(a), b.x, right(b))
const join = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)

  return {
    x,
    y,
    width: Math.max(right(a), right(b)) - x,
    height: Math.max(bottom(a), bottom(b)) - y,
  }
}
const wordsOf = ({ name, text }: AroundItem) => (text ?? name ?? '').replace(/\s+/gu, ' ').trim()
const fileIn = (text: string) =>
  FILES.has(
    /^\S.*[^\s.]\.(\w+)$|^\S\.(\w+)$/u.exec(text)?.slice(1).find(Boolean)?.toLowerCase() ?? '',
  )
    ? text
    : null
/** "Remove beach.jpg" names the file too. */
const fileAfter = (text: string) => fileIn(text) && (fileIn(text.replace(/^\S+\s+/u, '')) ?? text)

type Part = AroundItem & { at: number; inside: Part[] }

function treeOf(items: readonly AroundItem[]) {
  const parts = items.map((item, at): Part => ({ ...item, at, inside: [] }))

  for (const part of parts) if (part.parent !== undefined) parts[part.parent]?.inside.push(part)

  return parts.filter(({ parent }) => parent === undefined)
}
const flat = (part: Part): Part[] => [part, ...part.inside.flatMap(flat)]

/** A button that takes something away, or a small one that does not say what it does. */
function removes(part: Part): 'named' | 'mute' | null {
  if (part.role !== 'AXButton' && part.role !== 'AXMenuButton') return null
  if (Math.min(part.width, part.height) >= CONTROL) return null
  const says = wordsOf(part)

  if (!says) return 'mute'
  const care = careOf(says.normalize('NFKC').toLowerCase())

  return CROSS.test(says) || care.deletes || care.undoes ? 'named' : null
}
const isImage = (part: Part) => part.role === 'AXImage' && Math.min(part.width, part.height) >= ICON
const isText = (part: Part) => part.role === 'AXStaticText' && wordsOf(part) !== ''
/** What shows something and has no words of its own. */
const isShape = (part: Part) =>
  isImage(part) ||
  part.role === 'AXProgressIndicator' ||
  (part.subrole === 'AXEmptyGroup' && Math.min(part.width, part.height) >= ICON) ||
  (CONTROLS.test(part.role) && Math.min(part.width, part.height) >= CONTROL)

const says = (part: Part) => flat(part).some((one) => isText(one) || isImage(one))
const isRow = (part: Part | undefined): part is Part =>
  !!part &&
  HOLDERS.test(part.role) &&
  says(part) &&
  !flat(part).some((one) => removes(one) === 'named')

/** Nothing but files and pictures: in a list of messages somebody also says something. */
function onlyFiles(part: Part) {
  const shown = flat(part).filter((one) => isText(one) || isImage(one))
  const file = (one: Part) => !!fileAfter(wordsOf(one))

  return (
    shown.some(file) && shown.every((one) => isImage(one) || file(one) || SIZE.test(wordsOf(one)))
  )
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
