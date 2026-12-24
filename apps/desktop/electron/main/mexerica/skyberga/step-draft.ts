// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'
import { controlIdentityOf } from './control-identity.ts'
import { sameSurface } from './surface-policy.ts'
import type { ControlIdentity } from './control-identity.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import type { WorkStep } from './work-step.ts'
import type { Sight, StepWindow } from './window-view.ts'

export type DraftCheck = {
  title: string
  text: string
  role: string
  bounds: AxSnapshot['windowFrame']
  identity: ControlIdentity
}

export type StepBinding = { place?: string; draft?: DraftCheck }

const plain = (text?: string) => text?.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()

export const textFingerprint = (text: string) => createHash('sha256').update(text).digest('hex')

type Item = AxSnapshot['nodes'][number]
const MESSAGE_ROW = new Set(['AXRow', 'AXCell', 'AXGroup'])
const COMPLETE = /^(?:sent|delivered|enviad[oa]|entregue)$/iu
const labels = ({ label, title, description }: Item) => [
  ...new Set([label, title, description].filter((value): value is string => !!value)),
]

export function messageItems({ nodes }: AxSnapshot, insideField: (id: number | null) => boolean) {
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  const children = new Map<number, Item[]>()

  for (const node of nodes) {
    const parent = node.parent_index

    if (parent === null) continue
    const siblings = children.get(parent) ?? []

    siblings.push(node)
    children.set(parent, siblings)
  }

  return nodes.flatMap((node) => {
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

      if (!explicit && group.length > 2) return [{ text, sent: false }]
      states.push(...labels(row))
      const other = group.length === 2 && group.find((child) => child !== node)

      if (other && other.role === 'AXImage') states.push(...labels(other))
      else if (other && !explicit) return [{ text, sent: false }]
    }
    const sent =
      (explicit !== undefined || states.length > 0) && states.every((value) => COMPLETE.test(value))

    return [{ text, sent }]
  })
}

export type Sending = { name: string; before: ReturnType<typeof messageItems> }

export async function appearedInSentItems(
  expected: string,
  window: StepWindow,
  sending: Sending,
  look: () => Promise<Sight | null>,
  wait: () => Promise<boolean>,
) {
  const before = sending.before.filter(({ text }) => text === expected).length
  const until = performance.now() + 600

  do {
    const after = await look()

    if (after) {
      if (!sameSurface(after.window, window) || !after.names.includes(sending.name)) return false
      const matches = after.sentItems.filter(({ text }) => text === expected)

      if (matches.length === before + 1 && matches.every((item) => item.sent)) return true
    }
  } while (performance.now() < until && (await wait()))

  return false
}

export function expectedDraft(snapshot: AxSnapshot, action: WorkStep): DraftCheck | null {
  if (!action.selector || action.step?.action !== 'type_text' || !snapshot.windowTitle.trim())
    return null
  const { role, redactedLabel } = action.selector

  if (!['AXTextField', 'AXTextArea', 'AXComboBox'].includes(role)) return null
  const wanted = plain(redactedLabel)
  const matches = snapshot.nodes.filter(
    (node) =>
      node.role === role &&
      node.enabled !== false &&
      (!wanted ||
        [node.title, node.description, node.label].some((name) => plain(name) === wanted)),
  )
  const field = matches[0]

  if (matches.length !== 1 || !field?.frame) return null
  const identity = controlIdentityOf(field)

  if (!Object.values(identity).some(Boolean)) return null

  return {
    title: textFingerprint(snapshot.windowTitle),
    text: textFingerprint(action.step.args.text),
    role,
    bounds: field.frame,
    identity,
  }
}
