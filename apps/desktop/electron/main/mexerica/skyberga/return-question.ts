// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A Return with the cursor in a field sends what is written there, also when the person wrote it
// and Skyberga did not. What the field holds is not read, so it is asked about in any case.
import { isDraft, NO_DRAFTS } from './recipient.ts'
import { isCalendar, isWriting, readWorkSteps, returns, sendsOnReturn } from './work-step.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

const WRITES = /^AX(?:TextArea|TextField|ComboBox)$/u
/** What an app answers when it does not say which of its controls has the cursor. */
const UNSAID = /^AX(?:Window|WebArea|Group|ScrollArea|Unknown)$/u

const nameOf = ({ label, title, description }: AxFacts) =>
  [label, title, description].filter(Boolean).join(' ')

/** The field that takes the next key, as a step that wrote in it. Null when it is none. */
export function fieldInFocus(focus: AxFacts | null): WorkStep | null {
  if (!focus || focus.nameField) return null
  const unsaid = UNSAID.test(focus.role)

  if (!unsaid && !WRITES.test(focus.role)) return null
  // The title of a window is not the name of a field.
  const label = unsaid ? '' : nameOf(focus)
  const role = unsaid || focus.role === 'AXTextArea' ? 'AXTextArea' : 'AXTextField'

  const typed = (name: string) =>
    readWorkSteps([{ action: 'type', role, label: name, text: 'x' }])?.[0] ?? null

  // A name that cannot be read is no search box.
  return typed(label.slice(0, 100)) ?? typed('')
}

/** The same Return, now one that sends, when it goes to a field nobody is known to have left empty. */
export function returnThatSends(
  step: WorkStep,
  window: StepWindow | null | undefined,
  focus: (window: StepWindow) => AxFacts | null,
): WorkStep | null {
  if (step.ends || step.name || step.saveAs || !returns(step.direct)) return null
  // There it starts or ends a name, and nothing is ever sent.
  if (!window || window.bundleId === 'com.apple.finder') return null
  const at = focus(window)

  // A search may have been written without moving the cursor, and the Return goes where that is. A
  // field with no name may be the search box itself.
  if (step.stays && at && /^AX(?:TextField|ComboBox)$/u.test(at.role) && !nameOf(at)) return null
  const field = fieldInFocus(at)
  const sends = field && sendsOnReturn([field, step], NO_DRAFTS, window.bundleId)[1]

  return sends?.ends ? sends : null
}

/**
 * A Return in an app for writing, now one that sends, when it may press something else there: a
 * sheet that invites people, or an event with guests. Null when it only writes.
 */
export async function returnThatInvites(
  step: WorkStep,
  window: StepWindow | null | undefined,
  focus: (window: StepWindow) => AxFacts | null,
  sends: () => Promise<boolean>,
): Promise<WorkStep | null> {
  if (!step.stays || !window || !isWriting(window.bundleId)) return null
  const at = focus(window)
  const writes = !!at && WRITES.test(at.role)
  const asked = step.asked ?? step

  // A note is an area. A field of one line may be in a sheet, where a Return presses its button.
  const text = !asked.ends || at?.role === 'AXTextArea' || !!searchReturn(asked, at)

  if (writes && text && !isCalendar(window.bundleId)) return null
  if ((writes || !asked.ends) && !(await sends())) return null
  const mark = { what: 'other', to: asked.recipient, ...asked.mark, ends: 'send' } as const

  return { ...asked, ends: 'send', marked: true, mark }
}

/** A Return marked as sending with the cursor in a search box: it only searches. Null otherwise. */
export function searchReturn(step: WorkStep, focus: AxFacts | null): WorkStep | null {
  const { direct, recipient } = step

  if (direct?.action !== 'keys' || !/^(?:return|enter)$/iu.test(direct.keys) || recipient)
    return null
  if (!focus || !/^AX(?:TextField|ComboBox)$/u.test(focus.role) || !nameOf(focus)) return null
  const field = fieldInFocus(focus)

  return field && !isDraft(field)
    ? { ...step, ends: null, marked: false, mark: null, stays: true }
    : null
}
