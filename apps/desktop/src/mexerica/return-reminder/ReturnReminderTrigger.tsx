import clsx from 'clsx'
import { Bell, BellPlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import {
  RETURN_REMINDER_AWAY_MS,
  RETURN_REMINDER_LIMIT,
} from '../../../shared/mexerica/return-reminder'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { BergaMenuEntry } from '../berga/screen/menuEntries'
import { useBroadcastModeEnabled } from '../broadcast-mode/broadcastStore'

import { reminderAccount, requestReminder } from './client'
import { returnReminders } from './preference'

import type { ReminderScope } from '../../../shared/mexerica/return-reminder'

export function ReturnReminderTrigger({
  scope,
  inMenu,
}: {
  scope: ReminderScope
  /** Berga's new screen: a row of the header's menu instead of a button. */
  inMenu?: boolean
}) {
  const enabled = returnReminders.use()
  const presenting = useBroadcastModeEnabled()
  const account = reminderAccount()

  if (!enabled || presenting || !account) return null

  return (
    <ReminderEditor
      key={JSON.stringify([account, scope.teamId, scope.sessionId])}
      scope={scope}
      account={account}
      inMenu={inMenu}
    />
  )
}

function ReminderEditor({
  scope,
  account,
  inMenu,
}: {
  scope: ReminderScope
  account: string
  inMenu?: boolean
}) {
  const [draft, setDraft] = useState<{ id: string | null; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [hasReminder, setHasReminder] = useState(false)
  const stamp = useRef(0)
  const { userId, teamId, sessionId } = scope

  useEffect(() => {
    let active = true
    const refresh = () => {
      void requestReminder({ userId, teamId, sessionId }, { action: 'read' })
        .then((note) => active && setHasReminder(Boolean(note)))
        .catch(() => {})
    }
    const unsubscribe = window.api?.onReturnReminderChanged?.((owner, conversation, forgotten) => {
      if ((owner && owner !== account) || (conversation && conversation !== sessionId)) return
      if (forgotten) {
        stamp.current++
        setDraft(null)
      }
      refresh()
    })

    refresh()

    return () => {
      active = false
      stamp.current++
      unsubscribe?.()
    }
  }, [account, userId, teamId, sessionId])

  async function open() {
    const version = stamp.current

    try {
      const stored = await requestReminder(scope, { action: 'read' })

      if (reminderAccount() !== account || version !== stamp.current) return
      const note = typeof stored === 'object' ? stored : null

      setDraft({ id: note?.id ?? null, text: note?.text ?? '' })
    } catch {
      toast.error(t('Could not open the reminder.'))
    }
  }

  async function persist(remove: boolean) {
    if (!draft || saving) return
    setSaving(true)
    try {
      const saved =
        remove && draft.id
          ? await requestReminder(scope, { action: 'remove', expected: draft.id })
          : await requestReminder(scope, { action: 'save', text: draft.text, expected: draft.id })

      if (saved) setDraft(null)
      else if (saved === false) toast.error(t('The reminder changed. Reopen it and try again.'))
      else toast.error(t('Could not save'))
    } catch {
      toast.error(t('Could not save'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {inMenu ? (
        <BergaMenuEntry
          id="reminder"
          label={hasReminder ? t('Edit reminder') : t('Remind me')}
          icon={
            hasReminder ? (
              <Bell className="size-3.5 text-link" />
            ) : (
              <BellPlus className="size-3.5" />
            )
          }
          onSelect={() => void open()}
        />
      ) : (
        <IconButton
          size="sm"
          label={hasReminder ? t('Edit reminder') : t('Remind on return')}
          icon={hasReminder ? <Bell /> : <BellPlus />}
          className={clsx('titlebar-no-drag', hasReminder && 'text-link')}
          onClick={() => void open()}
        />
      )}
      <Modal
        open={draft !== null}
        onClose={() => !saving && setDraft(null)}
        title={t('Return reminder')}
        description={t(
          'This reminder stays on this device and appears after {minutes} minutes away.',
          {
            minutes: String(RETURN_REMINDER_AWAY_MS / 60_000),
          },
        )}
        width={440}
        closeOnBackdrop={false}
        footer={
          <div className="flex items-center justify-end gap-2 px-5 py-4">
            {draft?.id && (
              <Button
                variant="ghost"
                size="sm"
                className="me-auto"
                disabled={saving}
                onClick={() => void persist(true)}
              >
                {t('Remove')}
              </Button>
            )}
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDraft(null)}>
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={saving || !draft?.text.trim()}
              onClick={() => void persist(false)}
            >
              {t('Save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-2 px-5 py-4">
          <p className="text-sm text-secondary">{t('The Agent does not receive this note.')}</p>
          <textarea
            className={clsx(fieldClass, 'min-h-24 w-full resize-y p-2')}
            aria-label={t('Return reminder')}
            dir="auto"
            value={draft?.text ?? ''}
            maxLength={RETURN_REMINDER_LIMIT}
            onChange={(event) => {
              const text = event.target.value

              setDraft((previous) => (previous ? { ...previous, text } : previous))
            }}
          />
        </div>
      </Modal>
    </>
  )
}
