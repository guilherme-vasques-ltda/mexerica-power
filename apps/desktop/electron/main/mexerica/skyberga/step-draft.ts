// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'
import { controlIdentityOf } from './control-identity.ts'
import type { ControlIdentity } from './control-identity.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import type { WorkStep } from './work-step.ts'

export type DraftCheck = {
  title: string
  text: string
  role: string
  bounds: AxSnapshot['windowFrame']
  identity: ControlIdentity
}

export type StepBinding = { place?: string; draft?: DraftCheck }

const plain = (text?: string) => text?.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()
const hash = (text: string) => createHash('sha256').update(text).digest('hex')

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
    title: hash(snapshot.windowTitle),
    text: hash(action.step.args.text),
    role,
    bounds: field.frame,
    identity,
  }
}
