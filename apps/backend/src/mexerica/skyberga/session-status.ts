// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a computer answers to `status`: the open session and what it can do, or none.
import { isSkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'
import { sameGrant, sameOwner } from './session-grant'

import type { SkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'
import type { SessionOwner } from './session-grant'

type Device = { owner: SessionOwner; request: (op: string) => Promise<unknown> }
/** Hears what a computer answered when that opened no session, as it does while paused. */
export type Closed = (reply: unknown) => void

/** Whether that answer says the person holds a pause, with the reason an action gets then. */
export const pausedByPerson = (reply: unknown) =>
  (reply as { kind?: unknown } | null | undefined)?.kind === 'busy_human'

/** What the Agent is told then, wherever it is stopped. */
export const PAUSED_BY_PERSON =
  'busy_human: the person paused Skyberga, so nothing runs until they press Continue. Do not call ' +
  'skyberga_steps, or another screen or browser control tool, while it is paused. Tell them, in ' +
  'their language, that it is paused and to press Continue in the Skyberga bar, then ask you again.'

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
        files: reply?.files === true,
        settings: reply?.settings === true,
        windows: reply?.windows === true,
        replaceText: reply?.replaceText === true,
        replaceField: reply?.replaceField === true,
        seesWindow: reply?.seesWindow === true,
      }
    : null
}
