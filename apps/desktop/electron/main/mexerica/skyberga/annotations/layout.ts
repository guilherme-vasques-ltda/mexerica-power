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

function stepSlots(bounds: Bounds): Bounds[] {
  const diameter = 26
  const gap = 5
  const x = Math.round(bounds.x + (bounds.width - diameter) / 2)
  const y = Math.round(bounds.y + (bounds.height - diameter) / 2)

  return [
    { x: Math.floor(bounds.x) - diameter - gap, y },
    { x: Math.ceil(bounds.x + bounds.width) + gap, y },
    { x, y: Math.floor(bounds.y) - diameter - gap },
    { x, y: Math.ceil(bounds.y + bounds.height) + gap },
  ].map((slot) => ({ ...slot, width: diameter, height: diameter }))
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

export function pointLabels(snapshot: AxSnapshot): OcrLabel[] {
  const { window_id: windowId, windowFrame, nodes } = snapshot

  return nodes.flatMap(({ label, title, enabled, frame, role }) => {
    const text = title || label

    if (!text || !frame || enabled === false || !POINT_ROLES.has(role)) return []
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
): InkOp[] {
  const width = Math.min(size.width - 36, 340)

  if (width < 120) return []
  const height = Math.max(30, Math.ceil(Array.from(text).length / Math.floor(width / 10)) * 24)

  if (height > 84) return []
  const occupied = [
    ...visibleNodes(snapshot, size).map(({ bounds }) => bounds),
    ...localExclusion(snapshot.windowFrame, hud),
  ]
  const placements = [
    { x: 18, y: 50 },
    { x: 18, y: size.height - height - 18 },
    { x: size.width - width - 18, y: 50 },
    { x: size.width - width - 18, y: size.height - height - 18 },
  ]
  const space = placements.find((start) => {
    const box = { ...start, width, height }

    return within(box, size, 8) && occupied.every((bounds) => !overlap(box, bounds))
  })

  return space ? [{ op: 'text', ...space, text }] : []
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
  const steps: ExplanationStep[] = []
  const taken = localExclusion(snapshot.windowFrame, hud)

  for (const { bounds, role, title } of nodes) {
    if (role === 'AXStaticText' || reserved.test(title)) continue
    const slot = stepSlots(bounds).find(
      (box) =>
        within(box, size, 8) &&
        taken.every((other) => !overlap(box, other)) &&
        nodes.every((other) => !overlap(box, other.bounds)),
    )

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
    if (steps.length === 3) break
  }

  return steps
}
