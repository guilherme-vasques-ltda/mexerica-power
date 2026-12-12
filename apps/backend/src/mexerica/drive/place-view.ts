// Where a document's revision is kept, as its readers may see it (MEP-427).
import { getAgentDevice } from '@/lib/agent/devices/store'

import { storageFiles } from '../bot-storage/store'

import type { DrivePlace } from './contract'
import type { Revision } from './storage'

/** Where a revision is kept, as its readers see it: never a connection's or computer's id. */
export async function placeOf(
  teamId: string,
  rev: Revision,
  userId: string,
): Promise<{ place?: DrivePlace; placeLabel?: string; placeMine?: true }> {
  const file = await storageFiles().findOne(
    { _id: rev.fileId, teamId, 'origin.kind': 'document' },
    { projection: { location: 1 } },
  )
  const location = file?.location

  if (!location) return {}
  // Only the computer's owner sees its name; everyone else reads "the payer's computer".
  if (location.provider === 'device') {
    if (location.userId !== userId) return { place: 'computer' }
    const device = await getAgentDevice(location.userId, location.deviceId)

    return {
      place: 'computer',
      ...(device?.label ? { placeLabel: device.label } : {}),
      placeMine: true,
    }
  }

  return {
    place:
      location.provider === 's3' ? 'own' : location.provider === 'managed' ? 'operator' : 'server',
  }
}
