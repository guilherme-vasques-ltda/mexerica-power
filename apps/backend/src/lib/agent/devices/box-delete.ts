// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { destroyBox } from '@/lib/agent/devices/box-instabox'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { holderChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { revokeOpenRouterKey } from '@/lib/agent/devices/box-openrouter'
import {
  deleteAgentDevice,
  getAgentDevice,
  listTeamBoxes,
  revokeAgentDeviceCredential,
} from '@/lib/agent/devices/store'
import { logError } from '@/lib/observability'
import { keepBoxDeparture, keepOrphanKey } from '@/mexerica/team-data/origin/box-departures'

import type { AgentDevice } from '@/lib/agent/devices/store'

/**
 * Deletes a Box: kills the machine, closes its tunnel, revokes the OpenRouter key Nuphos gave
 * it, then removes its row. A machine
 * still pausing throws before anything is revoked, so the Box stays usable. False when
 * the machine may still run at the provider.
 */
export async function deleteBox(userId: string, deviceId: string): Promise<boolean> {
  const box = (await getAgentDevice(userId, deviceId))?.box
  const keyHash = box?.openRouterKeyHash
  const killed = await destroyBox(userId, deviceId)

  if (await revokeAgentDeviceCredential(userId, deviceId))
    await tunnelBus().publish(holderChannel(userId, deviceId), JSON.stringify({ t: 'revoke' }))
  if (keyHash && !(await revokeOpenRouterKey(keyHash)))
    await keepOrphanKey(keyHash, box!.teamId, userId, deviceId)
  await deleteAgentDevice(userId, deviceId)

  return killed
}

/**
 * A deleted team's Boxes go with it, so nothing keeps running that no one can reach. One
 * Box that fails is logged and does not stop the rest; a kill the provider refused is
 * already logged by destroyBox as agent.box.kill_failed with the team id.
 */
export async function deleteTeamBoxes(teamId: string, boxes: AgentDevice[]): Promise<void> {
  for (const box of boxes) {
    if (!(await keepBoxDeparture(box))) continue
    await deleteBox(box.userId, box.deviceId).catch((error: unknown) => {
      logError('agent.box.team_delete_failed', error, {
        team_id: teamId,
        user_id: box.userId,
        device_id: box.deviceId,
      })
    })
  }
}

/**
 * Runs `deleteTeam`, then deletes the team's Boxes if it answered `deleted`. They are listed
 * first, so a list that cannot be read stops the delete while it can still be tried again.
 */
export async function deleteTeamWithBoxes<Result extends string>(
  teamId: string,
  deleteTeam: (boxes: AgentDevice[]) => Promise<Result>,
): Promise<Result> {
  const boxes = await listTeamBoxes(teamId)
  const result = await deleteTeam(boxes)

  if (result === 'deleted') await deleteTeamBoxes(teamId, boxes)

  return result
}
