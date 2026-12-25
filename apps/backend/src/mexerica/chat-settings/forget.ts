import { db } from '@/lib/db'

import type { SettingProposal } from './store'

/**
 * A text the person erased from the versions of a Bot's instructions also leaves the cards already
 * decided, on the side that showed it. A card still open keeps what the person is about to decide.
 */
export async function forgetProposedInstructions(botId: string, text: string) {
  if (!text) return
  const cards = db().collection<SettingProposal>('mexerica_chat_setting_proposals')

  for (const side of ['before', 'after'] as const)
    await cards.updateMany(
      {
        botId,
        setting: 'bot.instructions',
        status: { $in: ['done', 'failed', 'refused'] },
        [side]: text,
      },
      { $set: { [side]: '', [`${side}Display`]: '' } },
    )
}
