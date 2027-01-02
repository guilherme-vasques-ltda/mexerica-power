// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the window shows around the field of a message, and how its parts are told apart.
import { careOf } from './careful-labels.ts'

export type Box = { x: number; y: number; width: number; height: number }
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
/** How far apart the parts of one box for writing are. */
export const GAP = 48
/** As far as the window is read around the field. */
export const REACH = 420
/** Smaller than this it is an icon. */
const ICON = 24
/** A control is no taller than this: a bigger button shows something. */
const CONTROL = 44

export const PHOTO = 40
export const CONTROLS =
  /^AX(?:Button|MenuButton|PopUpButton|CheckBox|RadioButton|Slider|ScrollBar|Switch|DisclosureTriangle|MenuItem|Link)$/u
export const HOLDERS =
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

export const DONE = /^\d{1,3}\s?%$/u
export const SIZE = /^[\d.,]+\s?(?:bytes|[kmgt]?i?b|[кмгт]?б|[kmgt]?o)$/iu

export const right = (box: Box) => box.x + box.width
export const bottom = (box: Box) => box.y + box.height
const between = (a: number, aEnd: number, b: number, bEnd: number) => Math.max(a - bEnd, b - aEnd)

export const apartDown = (a: Box, b: Box) => between(a.y, bottom(a), b.y, bottom(b))
export const apartAcross = (a: Box, b: Box) => between(a.x, right(a), b.x, right(b))
export const join = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)

  return {
    x,
    y,
    width: Math.max(right(a), right(b)) - x,
    height: Math.max(bottom(a), bottom(b)) - y,
  }
}
export const wordsOf = ({ name, text }: AroundItem) =>
  (text ?? name ?? '').replace(/\s+/gu, ' ').trim()
const fileIn = (text: string) =>
  FILES.has(
    /^\S.*[^\s.]\.(\w+)$|^\S\.(\w+)$/u.exec(text)?.slice(1).find(Boolean)?.toLowerCase() ?? '',
  )
    ? text
    : null

/** "Remove beach.jpg" names the file too. */
export const fileAfter = (text: string) =>
  fileIn(text) && (fileIn(text.replace(/^\S+\s+/u, '')) ?? text)

/** What a card says of a file whose name has no ending: "PDF", "3 pages · PDF". */
export const isKind = (text: string) =>
  text.split(/[·•|]/u).some((part) => {
    const word = part.trim()

    return word === word.toUpperCase() && FILES.has(word.toLowerCase())
  })

export type Part = AroundItem & { at: number; inside: Part[] }

export function treeOf(items: readonly AroundItem[]) {
  const parts = items.map((item, at): Part => ({ ...item, at, inside: [] }))

  for (const part of parts) if (part.parent !== undefined) parts[part.parent]?.inside.push(part)

  return parts.filter(({ parent }) => parent === undefined)
}
export const flat = (part: Part): Part[] => [part, ...part.inside.flatMap(flat)]

/** A button that takes something away, or a small one that does not say what it does. */
export function removes(part: Part): 'named' | 'mute' | null {
  if (part.role !== 'AXButton' && part.role !== 'AXMenuButton') return null
  if (Math.min(part.width, part.height) >= CONTROL) return null
  const says = wordsOf(part)

  if (!says) return 'mute'
  const care = careOf(says.normalize('NFKC').toLowerCase())

  return CROSS.test(says) || care.deletes || care.undoes ? 'named' : null
}
export const isImage = (part: Part) =>
  part.role === 'AXImage' && Math.min(part.width, part.height) >= ICON
export const isText = (part: Part) => part.role === 'AXStaticText' && wordsOf(part) !== ''
/** What shows something and has no words of its own. */
export const isShape = (part: Part) =>
  isImage(part) ||
  part.role === 'AXProgressIndicator' ||
  (part.subrole === 'AXEmptyGroup' && Math.min(part.width, part.height) >= ICON) ||
  (CONTROLS.test(part.role) && Math.min(part.width, part.height) >= CONTROL)

export const says = (part: Part) => flat(part).some((one) => isText(one) || isImage(one))
export const isRow = (part: Part | undefined): part is Part =>
  !!part &&
  HOLDERS.test(part.role) &&
  says(part) &&
  !flat(part).some((one) => removes(one) === 'named')
