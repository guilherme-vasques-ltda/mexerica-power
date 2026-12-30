// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import { bubbled } from './bot-pin-order'

import type { Item } from './types'

/** A pin whose chat types shows small dots on the face's top corner, never over the face. */
export const typingCorner = (bot: Item) => bubbled(bot) && bot.typing === true

export const showsDraft = (bot: Item) => bot.hasDraft && !bot.active && bot.dot !== 'waiting'

export function pinDescription(bot: Item): string | undefined {
  const labels = [
    bot.dot === 'waiting' ? t('Needs your input') : bot.dot ? t('Unread reply') : null,
    showsDraft(bot) ? t('Draft') : null,
  ].filter(Boolean)

  return labels.length ? labels.join('. ') : undefined
}
