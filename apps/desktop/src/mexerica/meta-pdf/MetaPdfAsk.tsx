import { LoaderCircle } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { Field } from '../connect-ai/ConnectAiParts'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { QUESTION_LIMIT } from './api'
import { limitsText, metaPdfIssueText } from './copy'

import type { MetaPdfIssue } from '../../../shared/mexerica/meta-pdf'
import type { MetaPdfAvailability } from './api'

/** The question; the PDF itself is picked in the system window, never in this one. */
export function MetaPdfAsk({
  access,
  question,
  preparing,
  issue,
  onChange,
  onManage,
  onCancel,
  onReview,
}: {
  access: MetaPdfAvailability
  question: string
  preparing: boolean
  issue?: MetaPdfIssue
  onChange: (question: string) => void
  onManage: () => void
  onCancel: () => void
  onReview: () => void
}) {
  const ready = question.trim().length > 0 && !preparing

  return (
    <>
      <ModalBody className="space-y-4">
        <div className="flex items-baseline justify-between gap-3 text-[12.5px] text-secondary">
          <span>{t('Meta, paid by {payer}', { payer: access.destination.payerLabel })}</span>
          <Button variant="ghost" size="sm" disabled={preparing} onClick={onManage}>
            {t('Documents key')}
          </Button>
        </div>
        <Field label={t('Your question about the PDF')}>
          <textarea
            className={`${fieldClass} resize-y py-2`}
            rows={3}
            value={question}
            maxLength={QUESTION_LIMIT}
            disabled={preparing}
            placeholder={t('For example: what are the payment deadlines?')}
            onChange={(event) => onChange(event.target.value)}
          />
        </Field>
        <p className="text-[12px] leading-5 text-tertiary">{limitsText()}</p>
      </ModalBody>
      <ModalFooter
        status={
          preparing ? (
            <span role="status" className="flex items-center gap-2">
              <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
              {t('Choose the PDF in the system window…')}
            </span>
          ) : (
            issue && (
              <span role="alert" className="text-status-danger">
                {metaPdfIssueText(issue)}
              </span>
            )
          )
        }
      >
        <Button variant="ghost" size="sm" disabled={preparing} onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button size="sm" disabled={!ready} onClick={onReview}>
          {t('Choose PDF and review')}
        </Button>
      </ModalFooter>
    </>
  )
}
