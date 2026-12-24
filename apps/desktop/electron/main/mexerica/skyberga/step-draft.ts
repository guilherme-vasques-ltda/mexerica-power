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

export async function appearedInSentItems(
  expected: string,
  window: StepWindow,
  sending: { name: string; before: string[] },
  look: () => Promise<Sight | null>,
  wait: () => Promise<boolean>,
) {
  const count = (items: string[]) => items.filter((value) => value === expected).length
  const until = performance.now() + 600

  do {
    const after = await look()

    if (after) {
      if (!sameSurface(after.window, window) || !after.names.includes(sending.name)) return false
      if (count(after.sentItems) > count(sending.before)) return true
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
