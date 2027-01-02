// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { InkFrameSize, InkOp } from '../../../../../../../packages/skyberga/src/v1.5.ts'
import type { AxSnapshot } from '../ax-resolver.ts'
import type { OcrLabel } from '../label-match.ts'

type Bounds = AxSnapshot['windowFrame']
const MARK_ROLES = new Set([
  'AXHeading',
  'AXButton',
  'AXLink',
  'AXTab',
  'AXCheckBox',
  'AXStaticText',
])
const reserved =
  /\b(?:password|passcode|pin|senha|contraseña|pagar|pay|delete|apagar|install|permitir|allow)\b/iu
const POINT_ROLES = new Set([
  'AXButton',
  'AXLink',
  'AXTab',
  'AXCheckBox',
  'AXRadioButton',
  'AXMenuItem',
])
const TEXT_ROLES = new Set(['AXHeading', 'AXStaticText'])
const ITEM_ROLES = new Set([
  ...POINT_ROLES,
  ...TEXT_ROLES,
  'AXCell',
  'AXImage',
  'AXRadioButton',
  'AXRow',
])
/** What a drawing never covers, even with no name or while it is off. */
const CONTROL_ROLES = new Set([
  ...MARK_ROLES,
  ...POINT_ROLES,
  'AXComboBox',
  'AXMenuButton',
  'AXPopUpButton',
  'AXSlider',
  'AXTextField',
  'AXCell',
  'AXImage',
])

/** Letters that take almost two of the others. */
const WIDE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}]/gu
const STEP_LIMIT = 3
const STEP_DIAMETER = 22
const STEP_GAP = 3

type Side = 'left' | 'above' | 'right'
/** The left of every control, or above every one. Left and right never appear together. */
const SIDES: readonly (readonly Side[])[] = [
  ['left'],
  ['above'],
  ['left', 'above'],
  ['right', 'above'],
]

function overlap(a: Bounds, b: Bounds) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function within(box: Bounds, size: InkFrameSize, margin = 0) {
  return (
    box.x >= margin &&
    box.y >= margin &&
    box.x + box.width <= size.width - margin &&
    box.y + box.height <= size.height - margin
  )
}

function distance(a: Bounds, b: Bounds) {
  return Math.hypot(
    Math.max(0, b.x - a.x - a.width, a.x - b.x - b.width),
    Math.max(0, b.y - a.y - a.height, a.y - b.y - b.height),
  )
}

function stepSlot({ x, y, width, height }: Bounds, side: Side): Bounds {
  const center = {
    x: Math.round(x + (width - STEP_DIAMETER) / 2),
    y: Math.round(y + (height - STEP_DIAMETER) / 2),
  }
  const place = {
    left: { ...center, x: Math.floor(x) - STEP_GAP - STEP_DIAMETER },
    above: { ...center, y: Math.floor(y) - STEP_GAP - STEP_DIAMETER },
    right: { ...center, x: Math.ceil(x + width) + STEP_GAP },
  }[side]

  return { ...place, width: STEP_DIAMETER, height: STEP_DIAMETER }
}

function occupiedPlaces({ windowFrame, nodes }: AxSnapshot): Bounds[] {
  return nodes.flatMap(({ label, title, frame, role }) =>
    frame &&
    frame.width > 0 &&
    frame.height > 0 &&
    CONTROL_ROLES.has(role) &&
    (title || label || !TEXT_ROLES.has(role))
      ? [{ ...frame, x: frame.x - windowFrame.x, y: frame.y - windowFrame.y }]
      : [],
  )
}

function visibleNodes(snapshot: AxSnapshot, size: InkFrameSize) {
  const { windowFrame, nodes } = snapshot

  return nodes.flatMap(({ label, title, enabled, frame, role }) => {
    if (!frame || !MARK_ROLES.has(role) || enabled === false || !(title || label)) return []
    const bounds = { ...frame, x: frame.x - windowFrame.x, y: frame.y - windowFrame.y }

    return within(bounds, size) ? [{ bounds, role, title: title || label || '' }] : []
  })
}

export const localExclusion = (window: Bounds, hud?: Bounds | null): Bounds[] =>
  hud
    ? [
        {
          ...hud,
          x: hud.x - window.x - 12,
          y: hud.y - window.y - 20,
          width: hud.width + 24,
          height: hud.height + 40,
        },
      ]
    : []

export function pointLabels(snapshot: AxSnapshot, items = false): OcrLabel[] {
  const { window_id: windowId, windowFrame, nodes } = snapshot

  return nodes.flatMap(({ label, title, enabled, frame, role }) => {
    const text = title || label

    if (!text || !frame || enabled === false || !(items ? ITEM_ROLES : POINT_ROLES).has(role))
      return []
    const bounds = { ...frame, x: frame.x - windowFrame.x, y: frame.y - windowFrame.y }

    return bounds.width > 0 && bounds.height > 0 && within(bounds, windowFrame)
      ? [{ text, rect: frame, windowId }]
      : []
  })
}

export function textMark(
  text: string,
  snapshot: AxSnapshot,
  size: InkFrameSize,
  hud?: Bounds | null,
  anchor?: Bounds,
): InkOp[] {
  const width = Math.min(size.width - 36, 340)

  if (width < 120) return []
  const letters = Array.from(text).length + (text.match(WIDE)?.length ?? 0)
  const height = Math.max(30, Math.ceil(letters / Math.floor(width / 10)) * 24)

  if (height > 84) return []
  const occupied = [...occupiedPlaces(snapshot), ...localExclusion(snapshot.windowFrame, hud)]
  const spot = anchor && {
    ...anchor,
    x: anchor.x - snapshot.windowFrame.x,
    y: anchor.y - snapshot.windowFrame.y,
  }
  const noteWidth = Math.min(width, Math.max(80, letters * 11))
  const beside = spot ? noteSlots(spot, noteWidth, height, size) : []
  const fits = (box: Bounds) =>
    box.y >= 35 && within(box, size, 8) && occupied.every((bounds) => !overlap(box, bounds))
  const space =
    beside.find(fits) ??
    (spot && shiftedNoteSlots(beside, occupied, spot).find(fits)) ??
    [
      { x: 18, y: 50 },
      { x: 18, y: size.height - height - 18 },
      { x: size.width - width - 18, y: 50 },
      { x: size.width - width - 18, y: size.height - height - 18 },
    ]
      .map(({ x, y }) => ({ x, y, width, height }))
      .find(fits)

  return space ? [{ op: 'text', x: space.x, y: space.y, text }] : []
}

function shiftedNoteSlots(slots: Bounds[], occupied: Bounds[], anchor: Bounds) {
  return slots
    .flatMap((slot, index) => {
      const vertical = index % 2 === 0
      const forward = index < 2
      const axis = vertical ? 'y' : 'x'
      const span = vertical ? 'height' : 'width'
      const cross = vertical ? 'x' : 'y'
      const crossSpan = vertical ? 'width' : 'height'
      const blockers = occupied
        .filter(
          (box) =>
            slot[cross] < box[cross] + box[crossSpan] && box[cross] < slot[cross] + slot[crossSpan],
        )
        .sort((a, b) => (forward ? a[axis] - b[axis] : b[axis] + b[span] - a[axis] - a[span]))
      const moved = { ...slot }

      for (const box of blockers) {
        if (!overlap(moved, box)) continue
        moved[axis] = forward
          ? Math.ceil(box[axis] + box[span])
          : Math.floor(box[axis] - slot[span])
      }

      return Math.abs(moved[axis] - slot[axis]) <= anchor[span] + slot.height ? [moved] : []
    })
    .sort((a, b) => distance(a, anchor) - distance(b, anchor))
}

function noteSlots(target: Bounds, width: number, height: number, size: InkFrameSize) {
  const gap = 9
  const x = Math.min(Math.max(14, target.x), size.width - width - 14)
  const y = target.y + (target.height - height) / 2

  return [
    { x, y: target.y + target.height + gap, width, height },
    { x: target.x + target.width + gap, y, width, height },
    { x, y: target.y - height - gap, width, height },
    { x: target.x - width - gap, y, width, height },
  ].map((box) => ({ ...box, x: Math.round(box.x), y: Math.round(box.y) }))
}

export type ExplanationStep = {
  mark: Extract<InkOp, { op: 'step' }>
  role: string
  title: string
}

export function explanationSteps(
  snapshot: AxSnapshot,
  size: InkFrameSize,
  hud?: Bounds | null,
): ExplanationStep[] {
  const nodes = visibleNodes(snapshot, size).sort(
    ({ bounds: a }, { bounds: b }) => a.y - b.y || a.x - b.x,
  )
  const occupied = occupiedPlaces(snapshot)
  const blocked = localExclusion(snapshot.windowFrame, hud)
  /** A number stays closer to its own control than to anything else, and covers nothing. */
  const freeSlot = (target: Bounds, sides: readonly Side[], taken: readonly Bounds[]) =>
    sides
      .map((side) => stepSlot(target, side))
      .find(
        (slot) =>
          within(slot, size, 8) &&
          taken.every((other) => !overlap(slot, other)) &&
          occupied.every((other) =>
            overlap(other, target)
              ? !overlap(slot, other)
              : distance(slot, other) > distance(slot, target),
          ),
      )
  const targets: typeof nodes = []

  for (const node of nodes) {
    if (node.role === 'AXStaticText' || reserved.test(node.title)) continue
    if (targets.some(({ bounds }) => overlap(bounds, node.bounds))) continue
    if (!freeSlot(node.bounds, ['left', 'above', 'right'], blocked)) continue
    targets.push(node)
    if (targets.length === STEP_LIMIT) break
  }
  let best: ExplanationStep[] = []

  for (const sides of SIDES) {
    const taken = [...blocked]
    const steps: ExplanationStep[] = []

    for (const { bounds, role, title } of targets) {
      const slot = freeSlot(bounds, sides, taken)

      if (!slot) continue
      taken.push(slot)
      steps.push({
        role,
        title,
        mark: {
          op: 'step',
          k: steps.length + 1,
          x: slot.x + slot.width / 2,
          y: slot.y + slot.height / 2,
        },
      })
    }
    if (steps.length > best.length) best = steps
  }

  return best
}
