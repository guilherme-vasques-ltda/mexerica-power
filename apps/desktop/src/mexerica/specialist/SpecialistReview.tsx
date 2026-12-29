import { useId, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { SpecialistAction, SpecialistSuggestion } from './contract'

export function specialistReason(reason: SpecialistSuggestion['reason']) {
  if (reason === 'sales') return t('Their role covers sales and negotiation.')
  if (reason === 'scheduling') return t('Their role covers scheduling.')
  return t('Their role covers billing.')
}

export function SpecialistReview({
  action,
  item,
  busy,
  onClose,
  onConfirm,
}: {
  action: SpecialistAction
  item: SpecialistSuggestion
  busy: boolean
  onClose: () => void
  onConfirm: (text: string) => void
}) {
  const [excerpt, setExcerpt] = useState(item.excerpt)
  const fieldId = useId()
  const helpId = useId()
  const consult = action === 'consult'

  return (
    <Modal
      open
      title={
        consult
          ? t('Consult {name}', { name: item.name })
          : t('Continue with {name}', { name: item.name })
      }
      description={specialistReason(item.reason)}
      width={520}
      onClose={busy ? undefined : onClose}
      closeOnBackdrop={false}
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-4 py-3">
          <Button size="sm" variant="secondary" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={busy || !excerpt.trim()}
            onClick={() => onConfirm(excerpt.trim())}
          >
            {busy ? t('Sending…') : consult ? t('Send consultation') : t('Send and open')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-4 text-[13px]">
        <p className="text-secondary">
          {consult
            ? t('The answer returns to this conversation.')
            : t('This opens a private conversation with the specialist. You can return here.')}
        </p>
        <div className="space-y-1.5">
          <label className="block font-medium text-primary" htmlFor={fieldId}>
            {t('Text to share')}
          </label>
          <textarea
            id={fieldId}
            aria-describedby={helpId}
            className="block w-full resize-y rounded-md border border-line-control bg-surface-sheet p-2 text-start text-primary outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
            rows={5}
            maxLength={1200}
            value={excerpt}
            disabled={busy}
            onChange={(event) => setExcerpt(event.target.value)}
          />
          <p className="text-[12px] text-secondary" id={helpId}>
            {t(
              'Keep the request, needed facts and open questions. Only this text goes to the specialist.',
            )}
          </p>
        </div>
      </div>
    </Modal>
  )
}
