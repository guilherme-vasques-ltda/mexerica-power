// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What pressing a control does, told by its name: whether it sends, pays or deletes.
import { books } from './booking-labels.ts'
import { careOf } from './careful-labels.ts'
import { actionOpening } from './decision-redaction.ts'
import { paysNow } from './pay-labels.ts'

import type { EndingKind } from './hold.ts'

const spoken = (label: string) => label.normalize('NFKC').toLowerCase()
/** "Move to Trash", and not the Trash itself, which only opens. */
const trashes = (label: string) =>
  careOf(spoken(label)).trashes && (/\s/u.test(label.trim()) || !/\p{Script=Latin}/u.test(label))

export const endingOfDrop = (on: string): EndingKind | null =>
  careOf(spoken(on)).trashes ? 'delete' : null

/** An item of a list that goes by the name of a file: "invite.txt" invites nobody. */
const isFile = (label: string, role: string) =>
  /^AX(?:Cell|Image|Row|StaticText|TextField)$/u.test(role) &&
  FILES.has(/^\S+\.(\w+)$/u.exec(label.trim())?.[1]?.toLowerCase() ?? '')
const FILES = new Set(
  (
    'txt md rtf pdf doc docx xls xlsx ppt pptx csv odt ods pages numbers key ' +
    'png jpg jpeg heic gif zip'
  ).split(' '),
)

/** What pressing a control with this name does, by its name alone. */
export function endingOfLabel(label: string, role = ''): EndingKind | null {
  if (isFile(label, role)) return null
  if (paysNow(label, false)) return 'send'
  const care = careOf(spoken(label))

  if (care.denies || care.undoes) return null
  if (care.deletes || (/^AX(?:Button|MenuItem)$/u.test(role) && trashes(label))) return 'delete'

  return care.sends || ((care.signs || books(label)) && role !== 'AXLink') ? 'send' : null
}

const BUTTON = /^AX(?:Button|MenuItem|MenuButton|PopUpButton|Link)$/u

type Named = { role: string; label?: string; title?: string; description?: string }
/** What a press does, and the name that says so. */
export type Ending = { ends: EndingKind; name: string }

const opensEnding = (name: string) => {
  const action = actionOpening(name)

  // A few words, as "Sign up" or "Create an account". A longer text only mentions it.
  const signs = careOf(spoken(name)).signs && name.trim().split(/\s+/u).length <= 4

  return (
    paysNow(name, true) ||
    signs ||
    books(name) ||
    (!!action && (!!endingOfLabel(action) || trashes(name)))
  )
}

/**
 * By any of the names a control goes by: a button with only an icon may say it in its description.
 * Past its first name, a text counts only when it opens with the action: "Shared with you" does not.
 */
function endingOfNames({ role, label, title, description }: Named): Ending | null {
  const [first, ...others] = [label, title, description].filter((name) => name?.trim())
  const names = [first, ...others.filter((other) => other && opensEnding(other))]
  const found = names.flatMap((name) => {
    const ends = name ? endingOfLabel(name, role) : null

    return name && ends ? [{ ends, name }] : []
  })

  // Of a payment, the name that says how much.
  return found.find(({ name }) => paysNow(name, true) && /\p{Nd}/u.test(name)) ?? found[0] ?? null
}

/** What a button does, by every name it goes by. Null for anything that is not a button. */
export const endingOfButton = (node: Named) => (BUTTON.test(node.role) ? endingOfNames(node) : null)

const TO = new Set('to for para pra pro a ao aos à às an ke kepada do'.split(' '))

/** The target a button itself names, as in "Send to Ana Souza" or "Delete report.txt". */
export function targetIn(label: string): string | null {
  const [verb = '', ...rest] = label.trim().split(/\s+/u)
  const ends = endingOfLabel(verb, 'AXButton')

  if (ends === 'delete') return trashes(label) ? null : rest.join(' ') || null
  if (ends !== 'send' || !TO.has(spoken(rest[0] ?? ''))) return null

  return rest.slice(1).join(' ') || null
}
