import { t } from '../../i18n/index.ts'

import type { BergaBot } from './types.ts'

export type BotPresence = { label: string; tone: 'running' | 'warning' | 'danger' }

/** Ready and free, ready but busy, or not ready, as the catalog last checked. */
export function botPresence(bot: Pick<BergaBot, 'ready' | 'busy'>): BotPresence {
  if (!bot.ready) return { label: t('Unavailable'), tone: 'danger' }

  return bot.busy
    ? { label: t('Busy'), tone: 'warning' }
    : { label: t('Available for work'), tone: 'running' }
}

/** A teammate's Bot: reached through a group, its computer and rule stay private. */
export const isTeammateBot = (bot: Pick<BergaBot, 'access' | 'owned'>) =>
  bot.access === 'group' || bot.owned === false
