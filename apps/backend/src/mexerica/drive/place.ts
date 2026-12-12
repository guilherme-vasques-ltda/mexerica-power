// Where a document's revisions live (MEP-427): only in its payer's own bucket or on their own
// computer. The operator's bucket and this server's disk take documents only when the operator
// says so, so by default the server keeps no document text of anyone.
import { managedPlace, payerBucket } from '../bot-storage/connections'
import { documentHost, liveMember } from '../bot-storage/device'
import { BotStorageError } from '../bot-storage/errors'

import type { DeviceDeps } from '../bot-storage/device'
import type { StorageLocation, StorageSpace } from '../bot-storage/types'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { ClientSession } from 'mongodb'

/** A bot's document goes to its computer; `host` is the computer its payer chose for a first one. */
export type DocumentHint = { bot?: string; host?: string }

/** The place for a new revision, in order: own bucket, contracted bucket, own computer, disk. */
export async function placeDocument(
  settings: Pick<
    MexericaBotStorageSettings,
    | 's3'
    | 's3Endpoints'
    | 'encryptionKeyId'
    | 'managed'
    | 'device'
    | 'driveManaged'
    | 'driveServerDisk'
  >,
  space: StorageSpace,
  hint: DocumentHint,
  session?: ClientSession,
  device: DeviceDeps = {},
): Promise<StorageLocation> {
  // Never a place of someone who is no longer in the team (MEP-427).
  if (!(await (device.member ?? liveMember)(space.payerUserId, space.teamId)))
    throw new BotStorageError(409, 'drive_no_place', 'Whoever pays for this space left the team')
  const own = await payerBucket(settings, space, session)

  if (own) return own
  if (settings.managed && settings.driveManaged) return managedPlace(settings.managed)
  const host = settings.device ? await documentHost(space, hint, device) : null

  if (host) return host
  if (settings.driveServerDisk) return space.location
  throw new BotStorageError(
    409,
    'drive_no_place',
    'Connect your own storage or a computer to keep documents',
  )
}
