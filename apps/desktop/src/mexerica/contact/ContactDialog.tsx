import clsx from 'clsx'
import { useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { CONTACT_EMAIL, contactLink, contactLinkFits } from './contact'

/**
 * Writes to the Mexerica team through the person's own email app (MEP-1964). No server takes part,
 * so it works the same on the official server and on a self-hosted one, and only the person sends.
 */
export function ContactDialog({ onClose }: { onClose: () => void }) {
  const [message, setMessage] = useState('')
  const [handedOver, setHandedOver] = useState(false)
  const link = contactLink(t('Message for the Mexerica team'), message)
  const empty = !message.trim()
  const tooLong = !contactLinkFits(link)

  const openEmail = async () => {
    try {
      await api.appOpenExternal(link)
      setHandedOver(true)
    } catch {
      // The error may carry the message, so it is neither shown nor reported.
      toast.error(
        t("Couldn't open your email app. Copy the message and send it to {email}.", {
          email: CONTACT_EMAIL,
        }),
      )
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.trim())
      toast.success(t('Copied'))
    } catch {
      toast.error(t('Could not copy message'), t('Select and copy the text manually.'))
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      closeOnBackdrop={false}
      title={t('Talk to the people who make Mexerica')}
      description={t(
        'Your email app opens with your text. It is only sent when you send it there.',
      )}
      width={480}
      footer={
        <ModalFooter>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {handedOver ? t('Close') : t('Cancel')}
          </Button>
          <Button size="sm" variant="secondary" disabled={empty} onClick={() => void copy()}>
            {t('Copy message')}
          </Button>
          <Button size="sm" disabled={empty || tooLong} onClick={() => void openEmail()}>
            {t('Open in email')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-3">
        <p className="select-text font-medium">{t('To: {email}', { email: CONTACT_EMAIL })}</p>
        <label className="flex flex-col gap-1 text-[12px] text-tertiary">
          {t('Message')}
          <textarea
            dir="auto"
            className={clsx(
              inputClasses,
              '!h-auto max-h-48 min-h-[8rem] resize-none overflow-y-auto py-2 [field-sizing:content]',
            )}
            value={message}
            onChange={(event) => {
              setMessage(event.target.value)
              setHandedOver(false)
            }}
          />
        </label>
        <div
          role="status"
          className={clsx(
            'text-[12.5px] leading-5 text-main',
            !tooLong && !handedOver && 'sr-only',
          )}
        >
          {tooLong &&
            t('This text is too long to open in email. Copy it and paste it in your email app.')}
          {!tooLong &&
            handedOver &&
            t('Finish in your email app. If it did not open, copy the message.')}
        </div>
        <p className="text-[12.5px] leading-5 text-secondary">
          {t(
            'Mexerica adds no screenshots, files or details about this computer. The team sees the email address you send from.',
          )}
        </p>
        <p className="text-[12.5px] leading-5 text-secondary">
          {t(
            'The email does not go through the server you use. On a self-hosted server, problems reported through a Bot stay with whoever runs it.',
          )}
        </p>
      </ModalBody>
    </Modal>
  )
}
