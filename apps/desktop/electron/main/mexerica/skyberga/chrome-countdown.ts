// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBarDestination, WORK_KINDS } from '../../../../../../packages/skyberga/src/bar.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { SkybergaHold } from './hold.ts'

/** Shorter than the server waits, so the bar never counts for a send nobody waits for. */
const COUNTDOWN_WAIT_MS = 15_000

/** A send in the person's Chrome, which only the extension there knows is about to go. */
export async function chromeCountdown(
  hold: Pick<SkybergaHold, 'wait'>,
  grant: SkybergaGrant,
  session: AbortSignal | null,
  body: Record<string, unknown>,
) {
  const what = WORK_KINDS.find((kind) => kind === body.what)
  const { to } = body

  if (!session || !what || !(to === null || isBarDestination(to))) return null
  const held = await hold.wait(
    grant,
    { kind: 'send', count: 1, what, to },
    AbortSignal.any([session, AbortSignal.timeout(COUNTDOWN_WAIT_MS)]),
  )

  return held !== null && typeof held === 'object' ? 'go' : held
}
