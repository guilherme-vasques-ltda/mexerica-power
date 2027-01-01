// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isPausing } from '@/mexerica/box-idle/pausing'

import { healBox } from './box-instabox'
import { boxesReachable, requireBoxesAvailable } from './box-instabox-client'
import { assertCanResume } from './box-instabox-limit'
import { parseLocalRuntimeId } from './local-runtime/address'
import { isDevicePresent } from './presence'
import { getAgentDevice } from './store'

import type { StartAdmission } from './box-start-admission'

/**
 * True when this runtime is a Box whose host is not connected; its machine is then
 * resumed in the background (healBox, at most once a minute). Nothing waits on it:
 * a send queues, and the session queue starts the turn once the Box is back.
 * A Box the team's vCPU limit cannot resume would never come back, so that is
 * refused now with the limit's 402 instead of queueing behind it. A wake asked on someone's
 * behalf passes `admit`, checked again right before the machine starts.
 */
export async function wakeOfflineBox(
  runtimeId: string | undefined,
  admit?: StartAdmission,
  /** Mexerica: when the newest message waiting for it was sent (cloud-work/place). */
  askedAt?: Date,
): Promise<boolean> {
  const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

  if (!ref) return false
  const device = await getAgentDevice(ref.userId, ref.deviceId)
  const box = device?.box

  if (device?.cloudWork) {
    const [{ wakeCloudComputer }, { cloudWorkDeps }] = await Promise.all([
      import('@/mexerica/cloud-work/place'),
      import('@/mexerica/cloud-work/deps'),
    ])

    return wakeCloudComputer(device, cloudWorkDeps(), askedAt)
  }
  // Whoever is pausing it finds what waits here and wakes it; the queue asks again meanwhile.
  if (isPausing(box)) return true
  if (await isDevicePresent(ref.userId, ref.deviceId)) return false

  if (!box?.sandboxId) return false
  requireBoxesAvailable(boxesReachable())
  // Only the deployment's account has a vCPU limit; a team's own account bills it.
  if (!box.accountId) await assertCanResume(box.teamId, box.sandboxId)
  healBox(ref.userId, ref.deviceId, admit)

  return true
}
