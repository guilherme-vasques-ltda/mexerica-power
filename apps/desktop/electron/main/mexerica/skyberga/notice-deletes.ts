// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A sheet or a dialog that speaks of deleting: what goes on from it deletes, even when the button
// only says "OK". Only its own words count, never those of the page or the message behind it.
import { nameOf } from './beside.ts'
import { careOf } from './careful-labels.ts'
import { confirms } from './form-buttons.ts'

import type { AxSnapshot } from './ax-resolver.ts'

type Window = Pick<AxSnapshot, 'nodes' | 'cut'>
type Node = AxSnapshot['nodes'][number]

const FIELD = /^AX(?:TextField|TextArea|ComboBox|SecureTextField|WebArea)$/u

/** The sheet or dialog in front, with what is in it but not what is written in its fields. */
export function noticeIn({ nodes }: Window): readonly Node[] | null {
  const notice = nodes.findLast(({ notice }) => notice)

  if (!notice) return null
  const inside = new Set([notice.index])

  return nodes.filter(({ index, parent_index, role }) => {
    if (parent_index === null || !inside.has(parent_index) || FIELD.test(role)) return false
    inside.add(index)

    return true
  })
}

/**
 * What the notice in front says, when it speaks of deleting and leaves a choice. One with a single
 * button only tells what happened, and one that was not read whole says nothing.
 */
export function deletingNotice(window: Window): string | null {
  const parts = window.cut ? null : noticeIn(window)

  if (!parts || parts.filter((one) => one.role === 'AXButton' && nameOf(one)).length < 2)
    return null
  const text = parts
    .flatMap((one) => (one.role === 'AXStaticText' && nameOf(one).trim()) || [])
    .join('\n')
  const care = careOf(text.normalize('NFKC').toLowerCase())

  return care.deletes || care.trashes ? text : null
}

/** The words of the notice this button goes on from. Null for its ways out and for other buttons. */
export function deletedBy(window: Window, button: Node): string | null {
  if (button.role !== 'AXButton' || !confirms(nameOf(button))) return null

  return noticeIn(window)?.includes(button) ? deletingNotice(window) : null
}

const plain = (text: string) => text.normalize('NFKC').toLowerCase()
const NUMBER = /\p{Nd}/u

/** Whether a notice is about the very thing the person just said yes to delete, and no more of it. */
export function sameDeletion(said: string, notice: string) {
  const [thing, text] = [plain(said).trim(), plain(notice)]
  const at = text.indexOf(thing)
  const next = [text[at - 1], text[at + thing.length]]

  if (!thing || at < 0 || next.some((one) => one && /[\p{L}\p{M}\p{N}]/u.test(one))) return false
  const rest = text.replaceAll(thing, ' ')

  return !NUMBER.test(rest)
}
