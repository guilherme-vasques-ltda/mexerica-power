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

/** Whether an event is open in its editor, and so may not be saved. */
export const editsEvent = ({ bundleId, nodes }: Pick<AxSnapshot, 'bundleId' | 'nodes'>) =>
  bundleId === CALENDAR && nodes.some(({ automation_id: id }) => id === 'title-field')

/** The button that opens the field of the guests, and invites nobody. */
export const opensGuests = ({ bundleId }: Pick<AxSnapshot, 'bundleId'>, id?: string) =>
  bundleId === CALENDAR && id === 'invitees-button'

/**
 * After the Return that adds an event: gives the one that saves it, while the cursor is in its title
 * and nothing in the window invites anyone. True once its editor closed with it, false when the event
 * may not be saved, and null when no editor opened.
 */
export async function savesEvent(
  { direct, ends }: WorkStep,
  window: { bundleId?: string } | undefined,
  look: () => Promise<Sight | null>,
  cursor: () => AxFacts | null | undefined,
  press: () => Promise<boolean>,
  signal: AbortSignal,
): Promise<boolean | null> {
  if (window?.bundleId !== CALENDAR || ends) return null
  if (direct?.action !== 'keys' || !/^(?:return|enter)$/iu.test(direct.keys)) return null
  const open = await watchFor(
    async () => {
      const sight = await look()

      return sight?.editing ? sight : null
    },
    signal,
    { watchMs: OPENS_MS },
  )

  if (!open) return null
  if (open.screen.cut || open.sends?.() !== false || cursor()?.role !== 'AXTextField') return false
  if (signal.aborted || !(await press())) return false
  const closed = await watchFor(
    async () => {
      const sight = await look()

      return sight && !sight.editing ? true : null
    },
    signal,
    { watchMs: CLOSES_MS },
  )

  return closed === true
}
