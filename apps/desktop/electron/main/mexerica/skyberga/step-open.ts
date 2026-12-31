// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { createStepHands } from './step-hands.ts'
import type { Sight } from './window-view.ts'
import type { SkybergaWork } from './work.ts'
import type { WorkStep } from './work-step.ts'

type Deps = Pick<ReturnType<typeof createStepHands>, 'arrives'> & {
  work: Pick<SkybergaWork, 'checkpoint'>
}

/**
 * Whether what a step opened came up after all. A pause or a lost connection may have cut the wait,
 * as while a browser starts: an address was handed over already, so it is only looked for.
 */
export async function openedLate(
  { work, arrives }: Deps,
  look: () => Promise<Sight | null>,
  current: { grant: SkybergaGrant },
  { direct }: WorkStep,
  signal: AbortSignal,
): Promise<boolean | 'stopped'> {
  for (;;) {
    const { generation } = current.grant
    const after = await work.checkpoint(current.grant, signal)

    if (!after) return 'stopped'
    current.grant = after.grant
    if (direct?.action === 'open_app' || direct?.action === 'switch_app')
      return (await look())?.screen.app === direct.app
    if (direct?.action !== 'open_url' || after.grant.generation === generation) return false
    if (await arrives(direct.url, after.grant, signal)) return true
  }
}
