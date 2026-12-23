// The Drive documents tied to a Bot (MEP-1606): its own go with it, a personal one it could open stays.
import type { DocumentRow } from '../drive/storage'
import type { StorageFile } from '../bot-storage/types'
import type { BotDeletion } from './store'
import type { Filter } from 'mongodb'

type Ids = Pick<BotDeletion, 'teamId' | 'sessionIds'>

/** Documents kept in the space of the Bot or of one of its owner's 1:1 chats with it. */
export const botDocuments = ({ teamId, sessionIds }: Ids): Filter<DocumentRow> => ({
  teamId,
  scope: { $in: ['bot', 'group'] },
  ref: { $in: sessionIds },
})

/** Personal documents the Bot was allowed to open. */
export const sharedWithBot = ({ teamId, sessionIds }: Ids): Filter<DocumentRow> => ({
  teamId,
  grants: { $elemMatch: { kind: 'bot', id: { $in: sessionIds } } },
})

/** Every revision, comment and old copy of these documents. */
export const documentFiles = (teamId: string, ids: string[]): Filter<StorageFile> => ({
  teamId,
  'origin.kind': 'document',
  folder: { $in: ids },
})
