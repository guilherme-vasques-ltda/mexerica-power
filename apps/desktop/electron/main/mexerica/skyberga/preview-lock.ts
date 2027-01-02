// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// On Windows, where this is still a preview, nothing is sent, paid or deleted: Skyberga stops before
// the button or the key and leaves that part to the person, with no question. In doubt it stops too.
// Both ways out of this computer look here right before the press, whoever asked for it: a list of
// steps, a click that came alone or Live.
import { approves } from '../../../../shared/mexerica/skyberga-saved/approves.ts'
import { answerOf } from './answer-words.ts'
import { endingOfDrop, endingOfLabel } from './label-ending.ts'
import { sendsForm } from './form-buttons.ts'
import { menuPath } from './live-keys.ts'
import { NO_DRAFTS, isDraft } from './recipient.ts'
import { fieldInFocus } from './return-question.ts'
import { FIELDS } from './single-field.ts'
import { readWorkSteps, returns, sendsOnReturn } from './work-step.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { AxFacts } from './confirm-policy.ts'
import type { WindowInput } from './live-keys.ts'
import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'

/** Set only on a test machine, to try the question itself on Windows. */
export const previewLocked = () =>
  process.platform === 'win32' && process.env.MEXERICA_SKYBERGA_WINDOWS_ENDS !== '1'

type Node = AxSnapshot['nodes'][number]
type Box = NonNullable<Node['frame']>

const PRESSED = /^AX(?:Button|MenuItem|MenuButton|PopUpButton|Link)$/u
/** Where a Return only opens or chooses what is under the cursor. */
const OPENS = /^AX(?:Row|Cell|Tab|List|Table|Outline)$/u
const namesOf = ({ label, title, description }: Omit<AxFacts, 'role'>) =>
  [label, title, description].filter((name): name is string => !!name?.trim())
/** "Yes", "OK" or "Confirm" does whatever the screen asks about, such as deleting three files. */
const agrees = (name: string, role: string) =>
  PRESSED.test(role) && (answerOf(name, 'send') === 'yes' || (role !== 'AXLink' && approves(name)))
const ends = (one: AxFacts) =>
  namesOf(one).some((name) => endingOfLabel(name, one.role) !== null || agrees(name, one.role))
/** A button of a page with fields that is not known to do something else. */
const mayEnd = (one: AxFacts) =>
  ends(one) || (one.role === 'AXButton' && !namesOf(one).some((name) => !sendsForm(name)))

const covers = (box: Box | undefined, inner: Box) => {
  const x = inner.x + inner.width / 2
  const y = inner.y + inner.height / 2

  return !!box && x >= box.x && y >= box.y && x < box.x + box.width && y < box.y + box.height
}

/** What a click on this control reaches: itself, what has it inside and what is drawn there. */
function reached(nodes: readonly Node[], node: Node) {
  const byIndex = new Map(nodes.map((one) => [one.index, one]))
  const inside = new Set<Node>([node])

  for (let at: Node | undefined = node; at?.parent_index != null && inside.size < 64;) {
    at = byIndex.get(at.parent_index)
    if (at) inside.add(at)
  }

  return [
    node,
    ...nodes.filter(
      (one) =>
        PRESSED.test(one.role) &&
        (inside.has(one) || (node.frame && covers(one.frame, node.frame))),
    ),
  ]
}

/** Whether a page is open with a field to write in, other than one that looks for something. */
function hasForm(nodes: readonly Node[]) {
  const page = new Set<number>()

  return nodes.some(({ index, parent_index: parent, role, label, title, description }) => {
    if (role === 'AXWebArea' || (parent !== null && page.has(parent))) page.add(index)
    if (!page.has(index) || !FIELDS.has(role) || role === 'AXSearchField') return false
    const name = (title || description || label || '').slice(0, 100)
    const [typed] = readWorkSteps([{ action: 'type', role, label: name, text: 'x' }]) ?? []

    return !typed || isDraft(typed)
  })
}

/** Whether a click may send, pay or delete. */
export function clickEnds(
  { action, args, target }: ActionIntent,
  { nodes }: Pick<AxSnapshot, 'nodes'>,
  token: string,
): boolean {
  // In a field of one line, a line break sends the form, also as Shift+Enter.
  if (action === 'type_text')
    return target.semantic.role !== 'AXTextArea' && /[\r\n]/u.test(args.text)
  if (action !== 'click' || args.button === 'right') return false
  if (args.to) return endingOfDrop(args.to.redactedLabel) !== null
  const node = nodes.find(({ element_token: one }) => one === token)

  if (!node) return true
  const one = hasForm(nodes) ? mayEnd : ends

  return reached(nodes, node).some(one)
}

/** Whether a key or an item of a menu may send, pay or delete. */
export function inputEnds(input: WindowInput, focus: AxFacts | null, bundleId: string): boolean {
  if (input.action === 'menu')
    return endingOfLabel(menuPath(input.menu).at(-1) ?? '', 'AXMenuItem') !== null
  if (input.action !== 'live_keys') return false
  const [key] = readWorkSteps([{ action: 'keys', keys: input.keys }]) ?? []

  if (!key || key.ends || !focus) return true
  const parts = input.keys.toLowerCase().split('+')
  const last = parts.at(-1) ?? ''
  const letter = /^[a-z0-9]$/u.test(last)
  const writes = FIELDS.has(focus.role) || !!focus.nameField

  // Alt and a letter press the button that has it underlined. Ctrl+D deletes in Explorer and Outlook.
  if (letter && (parts.includes('opt') || parts.includes('alt'))) return true
  if (/^(?:cmd|ctrl)\+d$/u.test(parts.join('+'))) return true
  // Outside a field, Delete takes away what is selected, and a letter alone chooses "Yes" or "Delete".
  if (/^(?:delete|backspace|forwarddelete)$/u.test(last)) return !writes
  if (letter && parts.every((part) => part === last || part === 'shift')) return !writes
  if (!returns(key.direct) && last !== 'space') return false
  if (PRESSED.test(focus.role)) return mayEnd(focus)
  if (writes || OPENS.test(focus.role)) {
    const field = fieldInFocus(focus)
    const files = /(?:^|[\\/])explorer(?:\.exe)?$/iu.test(bundleId)

    // There it opens what is selected, or ends a name.
    return (
      returns(key.direct) &&
      !files &&
      !!field &&
      sendsOnReturn([field, key], NO_DRAFTS, bundleId)[1]?.ends !== null
    )
  }

  // A box to tick, a number or a part with no name: a Return there presses the button of the form.
  return returns(key.direct) || ends(focus)
}
