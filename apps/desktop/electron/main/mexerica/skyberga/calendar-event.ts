// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Calendar on Mac keeps a new event in its editor, and only saves it when a Return in the title
// closes that. Known by the identifiers of its controls, which no language changes.
import { watchFor } from './step-evidence.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { Sight } from './window-view.ts'
import type { WorkStep } from './work-step.ts'
import type { AxSnapshot } from './ax-resolver.ts'

const CALENDAR = 'com.apple.iCal'
const OPENS_MS = 1000
const CLOSES_MS = 3000
const GUESTS = 'invitees-button'
/** All that the editor of an event with no guests has, besides its two choices with no identifier. */
const PLAIN = new Set([
  'title-field',
  'calendar-button',
  'location-field',
  'date-time-button',
  'alert-repeat-traveltime-button',
  GUESTS,
  'notes-url-attachments-button',
  'EventReminderControl',
])

/**
 * What Calendar has open: the field that adds an event, or the editor of one, which may not be saved.
 * `plain`: the editor has only what one with no guests has, and a guest would show as something else.
 */
export function eventIn({
  bundleId,
  nodes,
  cut,
}: Pick<AxSnapshot, 'bundleId' | 'nodes' | 'cut'>): 'field' | 'plain' | 'editor' | undefined {
  if (bundleId !== CALENDAR) return
  const title = nodes.find(({ automation_id: id }) => id === 'title-field')

  if (!title)
    return nodes.some(({ automation_id: id }) => id === 'QuickEventCell') ? 'field' : undefined
  const inside = new Set([title.parent_index])
  const parts = nodes.filter(({ index, parent_index }) => {
    if (!inside.has(parent_index)) return false
    inside.add(index)

    return true
  })
  const plain =
    !cut &&
    title.parent_index !== null &&
    parts.filter(({ automation_id: id }) => id === GUESTS).length === 1 &&
    parts.every(({ automation_id: id, role }) => (id ? PLAIN.has(id) : role === 'AXRadioButton'))

  return plain ? 'plain' : 'editor'
}

/**
 * After the Return that adds an event: gives the one that saves it, only when that Return opened the
 * editor from the field of a new event, the editor shows no guest and the cursor is in its title.
 * True once the editor closed with it, false when the event may not be saved, and null when no
 * event was being added.
 */
export async function savesEvent(
  { direct, ends }: WorkStep,
  before: Sight | null,
  look: () => Promise<Sight | null>,
  cursor: () => AxFacts | null | undefined,
  press: () => Promise<boolean>,
  signal: AbortSignal,
): Promise<boolean | null> {
  if (before?.event !== 'field' || ends) return null
  if (direct?.action !== 'keys' || !/^(?:return|enter)$/iu.test(direct.keys)) return null
  const edits = (sight: Sight | null) => sight?.event === 'plain' || sight?.event === 'editor'
  const open = await watchFor(
    async () => {
      const sight = await look()

      return edits(sight) ? sight : null
    },
    signal,
    { watchMs: OPENS_MS },
  )

  // With no editor, Calendar may have closed the field and added nothing.
  if (!open) return false
  if (open.event !== 'plain' || cursor()?.eventTitle !== true) return false
  if (signal.aborted || !(await press())) return false
  const closed = await watchFor(
    async () => {
      const sight = await look()

      return sight && !edits(sight) ? true : null
    },
    signal,
    { watchMs: CLOSES_MS },
  )

  return closed === true
}
