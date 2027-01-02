// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The text of the message a click on a page is about to send: which field has it, and whether its
// question may show it. Nothing here is sent anywhere.
import { hasBody, isBesideBody, isBody } from './recipient.ts'
import { otherTab, sameField } from './step-tab.ts'
import { sameWindow } from './window-view.ts'

import type { Drafts } from './recipient.ts'
import type { PendingDraft } from './step-draft.ts'
import type { Shown } from './step-place.ts'
import type { Sight } from './window-view.ts'
import type { WorkStep } from './work-step.ts'

/** The text of the message waiting on a page, after another step typed there. */
export function bodyAfter(step: WorkStep, confirmed: boolean, earlier?: PendingDraft) {
  if (isBody(step)) return { body: confirmed ? step : null, line: earlier?.line }
  const only = earlier?.line === undefined || (earlier.line && sameField(earlier.line, step))

  return {
    body: earlier?.body,
    line: confirmed && only ? step : null,
    ...(earlier?.mark && { mark: earlier.mark }),
  }
}

/**
 * The person wrote something else in the message while it was asked about, and nothing else changed:
 * its text is read again after this, and another one is asked about again.
 */
export function onlyText({ ends }: WorkStep, sight: Sight, place: Shown, earlier?: PendingDraft) {
  const text = earlier?.body ?? earlier?.line

  return (
    ends === 'send' &&
    !!text &&
    !!place.besideText &&
    place.besideText === sight.besideText?.(text) &&
    !otherTab(place.tab, sight.tab)
  )
}

/** What a click that sends on this page takes, for its question. Null when nothing tells it anymore. */
export function messageOn(
  sight: Sight,
  step: WorkStep,
  before: WorkStep | undefined,
  { drafts, earlier }: { drafts: Drafts; earlier?: PendingDraft },
): Pick<Shown, 'draft' | 'besideText' | 'reads'> | null {
  const body = hasBody(drafts) || earlier?.body !== undefined
  // No field that says it is for a message was written: the text may be in another one.
  const unsaid = !body && step.mark?.what === 'message'
  const text = body ? earlier?.body : unsaid ? earlier?.line : null
  const typed = before?.step?.action === 'type_text' ? before : null
  const told = text && !isBesideBody(text) ? ('shown' as const) : ('quiet' as const)
  const reads = unsaid && (text || typed) ? { reads: told } : {}

  // Written right before this, the cursor is still in it.
  if (typed && (!body || isBody(typed)))
    return { ...reads, ...(unsaid && text && { besideText: sight.besideText?.(text) }) }
  if (!body && !text) return reads
  const same =
    earlier &&
    text &&
    sameWindow(earlier.window, sight.window) &&
    earlier.window.site === sight.window.site &&
    !otherTab(earlier.tab, sight.tab)

  const draft = same && sight.draft?.(text)

  return draft
    ? {
        ...reads,
        draft: { ...draft, text: earlier.mark ?? draft.text },
        besideText: sight.besideText?.(text),
      }
    : null
}
