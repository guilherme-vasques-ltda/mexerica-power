import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { DialogFooter } from './cf-shared'

export function CronTriggersDialog({
  initial,
  onClose,
  onSave,
}: {
  initial: string[]
  onClose: () => void
  onSave: (crons: string[]) => Promise<void>
}) {
  const [text, setText] = useState(initial.join('\n'))
  const [saving, setSaving] = useState(false)

  async function save() {
    setSaving(true)
    try {
      const crons = text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)

      await onSave(crons)
    } catch (e) {
      toast.apiError(t('Failed to update cron triggers'), e, {
        fallback: t('Check your connection and try again.'),
      })
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Edit cron triggers')}
      description={t('One cron expression per line')}
      width={460}
    >
      <div className="px-5 py-4 space-y-2 text-[13px]">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          placeholder={'*/5 * * * *\n0 0 * * *'}
          className="w-full px-2.5 py-2 rounded-md bg-surface border border-line-control text-main outline-none focus:border-line-focus font-mono text-[12.5px]"
        />
      </div>
      <DialogFooter
        saving={saving}
        onCancel={onClose}
        onSave={() => void save()}
        label={t('Save')}
      />
    </Modal>
  )
}
