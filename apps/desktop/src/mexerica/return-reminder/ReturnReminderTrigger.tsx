import clsx from 'clsx'
import { Bell, BellPlus } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { AWAY_MS } from '../where-you-left-off/rule'

import { returnReminders } from './preference'
import {
  readReminder,
  removeReminder,
  RETURN_REMINDER_LIMIT,
  saveReminder,
  subscribeReminders,
} from './store'

import type { ReminderScope } from './store'

export function ReturnReminderTrigger({ scope }: { scope: ReminderScope }) {
  const enabled = returnReminders.use()
  const [draft, setDraft] = useState<{ id: string | null; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const hasReminder = useSyncExternalStore(
    subscribeReminders,
    () => {
      try {
        return Boolean(readReminder(scope))
      } catch {
        return false
      }
    },
    () => false,
  )

  if (!enabled) return null

  function open() {
    try {
      const stored = readReminder(scope)

      setDraft({ id: stored?.id ?? null, text: stored?.text ?? '' })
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
          ? await removeReminder(scope, draft.id)
          : await saveReminder(scope, draft.text, draft.id)

      if (saved) setDraft(null)
      else toast.error(t('The reminder changed. Reopen it and try again.'))
    } catch {
      toast.error(t('Could not save'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <IconButton
        size="sm"
        label={hasReminder ? t('Edit reminder') : t('Remind on return')}
        icon={hasReminder ? <Bell /> : <BellPlus />}
        className={clsx('titlebar-no-drag', hasReminder && 'text-link')}
        onClick={open}
      />
      <Modal
        open={draft !== null}
        onClose={() => !saving && setDraft(null)}
        title={t('Return reminder')}
        description={t(
          'This reminder stays on this device and appears after {minutes} minutes away.',
          {
            minutes: String(AWAY_MS / 60_000),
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
        <div className="px-5 py-4">
          <textarea
            className={clsx(fieldClass, 'min-h-24 w-full resize-y p-2')}
            aria-label={t('Return reminder')}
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
