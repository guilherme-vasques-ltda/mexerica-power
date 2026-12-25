import { db } from '@/lib/db'

import type { SettingProposal } from './store'

/**
 * A text the person erased from the versions of a Bot's instructions also leaves the cards, on the
 * side that showed it. One nobody decided expires with it: a blank text is never what they approve.
 * A run in progress already holds its text, and what it puts back is open but expired.
 */
export async function forgetProposedInstructions(botId: string, text: string) {
  if (!text) return
  const cards = db().collection<SettingProposal>('mexerica_chat_setting_proposals')

  for (const side of ['before', 'after'] as const)
    await cards.updateMany({ botId, setting: 'bot.instructions', [side]: text }, [
      { $set: { [side]: '', [`${side}Display`]: '', expiresAt: '$createdAt' } },
    ])
}
