// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBridgeId } from '../../../shared/mexerica/bot-bridge.ts'
import { t } from '../../i18n/index.ts'

import { isDate } from './connectionState.ts'
import { deliveryText } from './deliveryText.ts'

import type { BridgeReceipt } from '../../../shared/mexerica/bot-bridge-receipts'

const requestPrefix = 'bridge-request-'

export function bridgeRequestId(messageId: string) {
  const id = messageId.startsWith(requestPrefix) && messageId.slice(requestPrefix.length)

  return isBridgeId(id) ? id : undefined
}

export function readReceipts(value: unknown): BridgeReceipt[] {
  if (!Array.isArray(value)) return []

  return value.filter((item): item is BridgeReceipt => {
    if (!item || typeof item !== 'object') return false
    const receipt = item as Partial<BridgeReceipt>

    return (
      isBridgeId(receipt.requestId) &&
      isBridgeId(receipt.linkId) &&
      isDate(receipt.expiresAt) &&
      ['pending', 'claimed', 'recoverable', 'answered', 'expired', 'canceled'].includes(
        receipt.state ?? '',
      )
    )
  })
}

export function receiptText(receipt: BridgeReceipt, bot: string | undefined, now: number) {
  switch (receipt.state) {
    case 'canceled':
      return t('Request canceled because access changed')
    case 'expired':
      return isDate(receipt.fetchedAt)
        ? t('Request expired without a reply')
        : t('Request expired before pickup')
    case 'recoverable':
      return t('Available for one more pickup')
    case 'answered':
      return bot && isDate(receipt.answeredAt)
        ? deliveryText({ kind: 'answered', at: receipt.answeredAt }, now, bot)
        : t('Reply saved')
    case 'claimed':
      if (!isDate(receipt.fetchedAt)) return t('Pickup not confirmed')

      return bot
        ? deliveryText({ kind: 'fetched', at: receipt.fetchedAt }, now, bot)
        : t('Message fetched')
    case 'pending':
      return bot && isDate(receipt.noticeAcceptedAt)
        ? deliveryText({ kind: 'noticed', at: receipt.noticeAcceptedAt }, now, bot)
        : t('Waiting for pickup')
  }
}

/** The text as it was written, without the escapes stored with bridge messages. */
export const plainText = (text: string) => text.replace(/\\([\\`*_[\]<>!~|])/gu, '$1')

/** Unwraps the display name and escapes stored with a bridge request. */
export function requestDraft(text: string, bot: string, room: boolean) {
  const start = text.startsWith('@') ? text.indexOf('\n') : -1
  const content = plainText(start < 0 ? text : text.slice(start + 1))
  const mention = `@${bot}`

  return room && !content.startsWith(`${mention} `) ? `${mention} ${content}` : content
}
