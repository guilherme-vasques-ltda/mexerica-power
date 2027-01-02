import { useId, useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'

import { isConfirmationLink, isConfirmationReference } from './model'

export function StartConfirmationModal({
  starting,
  canLink,
  onStart,
  onClose,
}: {
  starting: boolean
  /** The creator, on a server that keeps the link (MEP-2636). */
  canLink?: boolean
  onStart: (request: string, link?: string) => void
  onClose: () => void
}) {
  const [request, setRequest] = useState('')
  const [link, setLink] = useState('')
  const hintId = useId()
  const reference = request.trim()
  const address = canLink ? link.trim() : ''
  const validLink = !address || isConfirmationLink(address)
  const valid = isConfirmationReference(reference) && validLink
  const submit = () => {
    if (valid && !starting) onStart(reference, address || undefined)
  }
  const onEnter = (event: { key: string }) => {
    if (event.key === 'Enter') submit()
  }

  return (
    <Modal
      open
      onClose={starting ? undefined : onClose}
      title={t('Start run')}
      width={480}
      closeOnBackdrop={false}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" size="sm" disabled={starting} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="button" size="sm" disabled={starting || !valid} onClick={submit}>
            {starting ? t('Starting…') : t('Start run')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-3 text-[12.5px]">
        <label className="block space-y-1">
          <span className="block text-secondary">{t('Request reference')}</span>
          <input
            dir="ltr"
            className={`${fieldClass} h-9 w-full px-3`}
            maxLength={80}
            value={request}
            disabled={starting}
            aria-invalid={Boolean(reference) && !isConfirmationReference(reference)}
            onChange={(event) => setRequest(event.target.value)}
            onKeyDown={onEnter}
          />
        </label>
        {canLink && (
          <div className="space-y-1">
            <label className="block space-y-1">
              <span className="block text-secondary">{t('Link to act on (optional)')}</span>
              <input
                type="url"
                dir="ltr"
                className={`${fieldClass} h-9 w-full px-3`}
                placeholder="https://"
                maxLength={2048}
                value={link}
                disabled={starting}
                aria-invalid={!validLink}
                aria-describedby={hintId}
                onChange={(event) => setLink(event.target.value)}
                onKeyDown={onEnter}
              />
            </label>
            <p id={hintId} className="text-[12px] text-tertiary">
              {t('Only you see this link, in the chat of this workflow. Use an https address.')}
            </p>
          </div>
        )}
      </ModalBody>
    </Modal>
  )
}
