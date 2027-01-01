import { config } from '@/config'
import { storageContext } from '@/mexerica/bot-storage/context'
import { actorFor } from '@/mexerica/drive/access'
import { hasPublicDraftLinks } from '@/mexerica/drive/public-visibility'
import { documents, readContent } from '@/mexerica/drive/storage'

import type { StorageBot } from '@/mexerica/bot-storage/bots'

export type CorrectionDocument = {
  id: string
  version: number
  sequence: number
}

export const correctionAvailable = () =>
  config.mexericaResearch.corrections === true &&
  config.mexericaBotStorage.enabled &&
  config.mexericaBotStorage.shared

/** Both membership and ownership are checked from storage, including after a late response. */
export async function privateCorrectionHead(bot: StorageBot, document: CorrectionDocument) {
  if (!correctionAvailable()) return null
  await actorFor(bot.teamId, bot.userId, bot.sessionId)

  const row = await documents().findOne({
    _id: document.id,
    teamId: bot.teamId,
    ownerId: bot.userId,
    sequence: document.sequence,
    'head.version': document.version,
    scope: 'personal',
    archived: false,
    published: { $exists: false },
    review: { $exists: false },
    grants: { $size: 0 },
  })

  return row && !(await hasPublicDraftLinks(bot.teamId, bot.userId, [row])) ? row : null
}

export async function correctionClaim(
  bot: StorageBot,
  document: CorrectionDocument,
  claim: string,
) {
  const row = await privateCorrectionHead(bot, document)

  if (!row) return false
  const content = await readContent(storageContext(), bot.teamId, row.head)
  const start = content.indexOf(claim)

  return start >= 0 && !content.includes(claim, start + 1)
}
