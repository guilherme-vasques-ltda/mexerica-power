// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 325] -- Draft identification and evidence use the same fields. */
import { createHash } from 'node:crypto'
import { controlIdentityOf } from './control-identity.ts'
import { driverFrame } from './geometry.ts'
import { wholeMessageField } from './message-field.ts'
import { DATES, nameless } from './named-alike.ts'
import { showsPage } from './recipient.ts'
import { sameSurface } from './surface-policy.ts'
import type { ControlIdentity } from './control-identity.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import type { Agreed } from './aim.ts'
import type { Place } from './step-place.ts'
import type { WorkStep } from './work-step.ts'
import type { Sight, StepWindow } from './window-view.ts'

export type DraftCheck = {
  title: string
  text: string
  role: string
  bounds: AxSnapshot['windowFrame']
  identity: ControlIdentity
  plainMessage?: true
}

/**
 * `body`: the step that wrote the text of a message on a page, without the text. Null when that text
 * is in doubt.
 * `line`: the same for the only text written there in a field that does not say it is for a message.
 * Null when there is more than one, or it is in doubt.
 * `mark`: of what the field has: the text written, or what the person put there since.
 */
export type PendingDraft = Place & {
  turnId: string
  body?: WorkStep | null
  line?: WorkStep | null
  mark?: string
}

export function draftForShortcut(place: Place, earlier: PendingDraft | undefined, turnId: string) {
  if (earlier?.turnId !== turnId || earlier.content !== place.content) return null

  return sameSurface(earlier.window, place.window) ? earlier.draft : null
}

export type StepBinding = {
  place?: string
  /** Whether a reading's tab is another than the one this step was placed in. */
  moved?: (tab: string | undefined) => boolean
  draft?: DraftCheck
  /** What the person already said yes to. It is good for that, and not for a button that does another thing. */
  agreed?: Agreed
  /** The button after a password: the tab is looked at once more with the button in hand. */
  held?: boolean
  /** The work goes on after this step even when its effect was not seen. */
  goesOn?: boolean
  /** Who asked tries again by itself when nothing was sent, and says it when it gives up. */
  retried?: boolean
  /** The step was left to the person: a password, the Vault or a purchase nobody asked for. */
  onLocked?: () => void
}

const plain = (text?: string) => text?.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()

export const textFingerprint = (text: string) => createHash('sha256').update(text).digest('hex')

type Item = AxSnapshot['nodes'][number]
export type MessageProbe = { expected: string; matches?: boolean[] | null }
const MESSAGE_ROW = new Set(['AXRow', 'AXCell', 'AXGroup'])
const COMPLETE = /^(?:sent|delivered|enviad[oa]|entregue)$/iu
const labels = ({ label, title, description }: Item) => [
  ...new Set([label, title, description].filter((value): value is string => !!value)),
]

function contains(outer: Item['frame'], inner: Item['frame'], margin = 0) {
  return (
    !!outer &&
    !!inner &&
    outer.x - margin <= inner.x &&
    outer.y - margin <= inner.y &&
    outer.x + outer.width + margin >= inner.x + inner.width &&
    outer.y + outer.height + margin >= inner.y + inner.height
  )
}

function displayRow(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const row = value as Record<string, unknown>

  if (
    typeof row.role !== 'string' ||
    typeof row.depth !== 'number' ||
    !Number.isSafeInteger(row.depth) ||
    row.depth < 0 ||
    row.depth > 64
  )
    return null

  return {
    role: row.role,
    depth: row.depth,
    parent: row.parent_index ?? null,
    frame: driverFrame(row.frame),
    web: row.in_web_content === true,
    label: typeof row.label === 'string' ? row.label : '',
  }
}

const CONTAINER = new Set(['AXWindow', 'AXList', 'AXTable', 'AXScrollArea', ...MESSAGE_ROW])

export function readDisplayMessage(
  snapshot: AxSnapshot,
  result: Record<string, unknown>,
  probe: MessageProbe,
) {
  if (showsPage(snapshot)) return
  probe.matches = null
  if (
    !Array.isArray(result.observations) ||
    result.observations.length > 500 ||
    result.observations_truncated ||
    result.truncated
  )
    return
  const rows = result.observations.map(displayRow)

  if (rows.some((row) => !row)) return
  const byIndex = new Map(snapshot.nodes.map((node) => [node.index, node]))
  const outsideEditor = (at: number, level: number, parent: unknown) => {
    for (let i = at - 1; i >= 0 && level > 0; i--) {
      const ancestor = rows[i]

      if (!ancestor || ancestor.depth >= level) continue
      if (ancestor.web || !CONTAINER.has(ancestor.role)) return false
      level = ancestor.depth
    }
    for (let depth = 0; depth < 64; depth++) {
      if (parent === null) return true
      if (typeof parent !== 'number') return false
      const node = byIndex.get(parent)

      if (!node || !CONTAINER.has(node.role)) return false
      parent = node.parent_index
    }

    return false
  }
  const matches: boolean[] = []

  for (const [i, body] of rows.entries()) {
    if (
      body?.role !== 'AXStaticText' ||
      !body.label ||
      textFingerprint(body.label) !== probe.expected
    )
      continue
    const wrapper = rows[i - 1]
    const repeatsText =
      wrapper?.role === 'AXUnknown' &&
      !wrapper.web &&
      wrapper.label === body.label &&
      wrapper.parent === body.parent &&
      wrapper.depth + 1 === body.depth &&
      contains(wrapper.frame, body.frame) &&
      contains(body.frame, wrapper.frame)
    const at = i - (repeatsText ? 2 : 1)
    const row = rows[at]
    const next = rows[i + 1]

    matches.push(
      !!row &&
        !row.web &&
        !body.web &&
        MESSAGE_ROW.has(row.role) &&
        COMPLETE.test(row.label) &&
        body.depth === row.depth + (repeatsText ? 2 : 1) &&
        (!next || next.depth <= row.depth) &&
        body.parent === row.parent &&
        outsideEditor(at, row.depth, row.parent) &&
        contains(snapshot.windowFrame, row.frame) &&
        contains(row.frame, body.frame, 1),
    )
  }
  probe.matches = matches
}

export function messageItems(
  { nodes }: AxSnapshot,
  insideField: (id: number | null) => boolean,
  probe?: MessageProbe,
) {
  if (probe?.matches === null) return null
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  const children = new Map<number, Item[]>()

  for (const node of nodes) {
    const parent = node.parent_index

    if (parent === null) continue
    const siblings = children.get(parent) ?? []

    siblings.push(node)
    children.set(parent, siblings)
  }

  const result = nodes.flatMap((node) => {
    const { role, parent_index: parent } = node

    if ((role !== 'AXStaticText' && role !== 'AXButton') || insideField(parent)) return []
    const row = parent === null ? null : byIndex.get(parent)

    if (parent !== null && !row) return []
    const fields = labels(node)
    const body = fields.find((value) => !COMPLETE.test(value)) ?? fields[0]

    if (!body) return []
    const explicit = /^(?:sent|enviad[oa]): ([\s\S]+)$/iu.exec(body)?.[1]

    if (!explicit && role !== 'AXStaticText') return []
    const text = textFingerprint(explicit ?? body)
    const states = fields.filter((value) => value !== body)

    if (row && MESSAGE_ROW.has(row.role)) {
      const group = children.get(row.index) ?? []

      if (
        !explicit &&
        (group.length > 2 || node.depth !== row.depth + 1 || !contains(row.frame, node.frame))
      )
        return [{ text, sent: false }]
      states.push(...labels(row))
      const other = group.length === 2 && group.find((child) => child !== node)

      if (
        other &&
        other.role === 'AXImage' &&
        other.depth === node.depth &&
        contains(row.frame, other.frame)
      )
        states.push(...labels(other))
      else if (other && !explicit) return [{ text, sent: false }]
    }
    const sent =
      (explicit !== undefined || states.length > 0) && states.every((value) => COMPLETE.test(value))

    return [{ text, sent }]
  })

  if (probe?.matches) for (const sent of probe.matches) result.push({ text: probe.expected, sent })

  return result
}

export type Sending = { name: string; before: ReturnType<typeof messageItems> }

export async function appearedInSentItems(
  expected: string,
  window: StepWindow,
  sending: Sending,
  look: () => Promise<Sight | null>,
  wait: () => Promise<boolean>,
) {
  if (!sending.before) return false
  const before = sending.before.filter(({ text }) => text === expected).length
  const until = performance.now() + 600

  do {
    const after = await look()

    if (after) {
      if (!sameSurface(after.window, window) || !after.names.includes(sending.name)) return false
      const matches = after.sentItems?.filter(({ text }) => text === expected)

      if (matches?.length === before + 1 && matches.every((item) => item.sent)) return true
    }
  } while (performance.now() < until && (await wait()))

  return false
}

/** A field of a window, as the helper finds it again, and the text it is to hold. */
export function fieldIn(
  { windowTitle }: Pick<AxSnapshot, 'windowTitle'>,
  field: Item,
  text = '',
): DraftCheck | null {
  if (!field.frame || !windowTitle.trim()) return null

  return {
    title: textFingerprint(windowTitle),
    text: textFingerprint(text),
    role: field.role,
    bounds: field.frame,
    identity: controlIdentityOf(field),
  }
}

export function expectedDraft(
  snapshot: AxSnapshot,
  action: WorkStep,
  privateMessage = false,
): DraftCheck | null {
  if (!action.selector || action.step?.action !== 'type_text') return null
  const { role, redactedLabel } = action.selector

  if (!['AXTextField', 'AXTextArea', 'AXComboBox'].includes(role) && !DATES.has(role)) return null
  const wanted = plain(redactedLabel)
  const fields = snapshot.nodes.filter((node) => node.role === role && node.enabled !== false)
  const matches = wanted
    ? fields.filter((node) =>
        [node.title, node.description, node.label].some((name) => plain(name) === wanted),
      )
    : fields.length > 1
      ? fields.filter(nameless)
      : fields
  const field = matches[0]
  const draft = field && matches.length === 1 && fieldIn(snapshot, field, action.step.args.text)

  if (!draft) return null
  if (privateMessage && (!wanted || !wholeMessageField(snapshot, field, draft.identity)))
    return null

  return { ...draft, ...(privateMessage && { plainMessage: true }) }
}
