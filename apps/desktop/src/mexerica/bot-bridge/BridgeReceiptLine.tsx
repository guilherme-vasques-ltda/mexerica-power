// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useContext } from 'react'

import { externalMention } from '../../../shared/mexerica/bot-bridge'
import { Button } from '../../components/ui/button'
import { VisualizePromptContext } from '../../components/agent/visualize/visualizePromptContext'
import { t } from '../../i18n'

import { receiptText, requestDraft } from './receiptState'
import { useNow } from './stateText'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { BridgeReceipt } from '../../../shared/mexerica/bot-bridge-receipts'

export function BridgeReceiptLine({
  receipt,
  bot,
  channel,
  text,
}: {
  receipt: BridgeReceipt
  bot?: BridgeLink
  channel: string
  text: string
}) {
  const now = useNow()
  const draft = useContext(VisualizePromptContext)
  const grant = bot?.conversations.find((item) => item.channel === channel)
  const expired = receipt.state === 'expired'
  const attention = expired || receipt.state === 'recoverable' || receipt.state === 'canceled'
  const active =
    bot && grant && !grant.paused && (!bot.expiresAt || Date.parse(bot.expiresAt) > now)

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-2 pe-[2.375rem] ps-2 text-xs">
      <span className={attention ? 'text-status-warning' : 'text-secondary'}>
        {receiptText(receipt, bot?.name, now)}
      </span>
      {expired && active && draft && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            const room = grant.kind === 'room'

            draft.insert(
              requestDraft(text, bot.name, room),
              undefined,
              room
                ? [{ id: externalMention(bot.id), displayName: bot.name, offset: 0 }]
                : undefined,
            )
          }}
        >
          {t('Draft new request')}
        </Button>
      )}
    </div>
  )
}
