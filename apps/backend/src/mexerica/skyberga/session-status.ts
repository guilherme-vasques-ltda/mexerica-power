// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a computer answers to `status`: the open session and what it can do, or none.
import { isSkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'
import { sameGrant, sameOwner } from './session-grant'

import type { SkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'
import type { SessionOwner } from './session-grant'

type Device = { owner: SessionOwner; request: (op: string) => Promise<unknown> }
/** Hears what a computer answered when that opened no session, as it does while paused. */
export type Closed = (reply: unknown) => void

export async function status(link: Device, expected?: SkybergaGrant, closed?: Closed) {
  const reply = (await link.request('status')) as Record<string, unknown> | null
  const grant = reply?.grant

  if (!grant) closed?.(reply)

  return isSkybergaGrant(grant) &&
    sameOwner(link.owner, grant) &&
    (!expected || sameGrant(grant, expected))
    ? {
        grant,
        consent: reply?.cloudConsent === true,
        contractVersion: typeof reply?.contractVersion === 'string' ? reply.contractVersion : '1.4',
        inkEnabled: reply?.inkEnabled === true,
        steps: reply?.steps === true && reply.recipients === true,
        stepResult: reply?.stepResult === 1,
        pointer: reply?.pointer === true,
      }
    : null
}
