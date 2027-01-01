import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { mailClient } from './client'
import { mailError } from './errors'
import { mailKeys } from './keys'

import type { Message } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'
import type { MailScope } from './client'

export function StockReply({
  item,
  source,
  scope,
}: {
  item: FollowUpCard
  source: Message
  scope: MailScope
}) {
  const [text, edit] = useState(() =>
    t('Hi! The item you asked about is available again. Would you like more details?'),
  )
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const pending = useRef(false)
  const {
    stockNotice: notice,
    stockCondition: condition,
    accountId,
    messageId,
    version,
    address,
  } = item
  const proof = notice?.proof
  const token = notice?.token

  if (
    !notice ||
    !condition ||
    !proof ||
    !token ||
    source.id !== messageId ||
    source.accountId !== accountId ||
    source.from.length !== 1 ||
    source.from[0]?.address.toLowerCase() !== proof.peer
  )
    return null
  if (saved)
    return (
      <p role="status">
        {t('Draft saved')} · {t('Drafts|mail')}
      </p>
    )
  if (!notice.canPrepare) return null
  const save = async () => {
    if (!notice.canSave || pending.current || !text.trim()) return
    pending.current = true
    setBusy(true)
    try {
      await mailClient(scope).changeReminder({
        action: 'stockReply',
        accountId,
        messageId,
        version,
        token,
        sourceId: condition.sourceId,
        episode: proof.episode,
        revision: proof.revision,
        peer: proof.peer,
        from: address,
        subject: source.subject,
        text,
      })
      setSaved(true)
      toast.success(t('Draft saved'))
      void queryClient.invalidateQueries({ queryKey: mailKeys.drafts(scope) })
    } catch (error) {
      mailError(t('Could not verify this conversation.'), error)
      pending.current = false
    } finally {
      setBusy(false)
      void queryClient.invalidateQueries({ queryKey: mailKeys.reminders(scope) })
    }
  }

  return (
    <div className="space-y-2">
      <p className="break-words text-xs text-secondary">
        {t('From')} <bdi>{address}</bdi> · {t('To')} <bdi>{proof.peer}</bdi>
      </p>
      <p className="text-xs text-secondary">
        {t('Back in stock')} ·{' '}
        <bdi>
          {condition.item} · {condition.variant}
        </bdi>
      </p>
      <textarea
        className={fieldClass + ' min-h-24 py-2'}
        aria-label={t('Draft')}
        maxLength={4000}
        value={text}
        disabled={busy}
        onChange={(e) => edit(e.target.value)}
      />
      {notice.canSave && (
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || !text.trim()}
          onClick={() => void save()}
        >
          {t('Save draft')}
        </Button>
      )}
    </div>
  )
}
