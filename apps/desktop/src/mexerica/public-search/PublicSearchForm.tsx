import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'

import {
  PUBLIC_SEARCH_QUERY_LIMIT,
  publicSearchRequest,
  usdInputMicros,
} from '../../../shared/mexerica/public-search'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { Field } from '../connect-ai/ConnectAiParts'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { costPlaceholder, costRangeText, publicSearchFailureText } from './publicSearchCopy'

import type {
  PublicSearchFailure,
  PublicSearchRequest,
} from '../../../shared/mexerica/public-search'

export type PublicSearchFormValue = { query: string; cost: string }

/** What to search and the most it may cost; nothing is sent until the review is confirmed. */
export function PublicSearchForm({
  value,
  preparing,
  failure,
  onChange,
  onCancel,
  onReview,
}: {
  value: PublicSearchFormValue
  preparing: boolean
  failure?: PublicSearchFailure['reason']
  onChange: (value: PublicSearchFormValue) => void
  onCancel: () => void
  onReview: (request: PublicSearchRequest) => void
}) {
  const [touched, setTouched] = useState(false)
  const micros = usdInputMicros(value.cost)
  const request = publicSearchRequest(value.query, micros)
  const costWrong = touched && value.cost.trim() !== '' && micros === null

  return (
    <>
      <ModalBody className="space-y-4">
        <p className="text-[13px] leading-5 text-main">
          {t('Only this search text goes to the web search. The chat history is not sent.')}
        </p>
        <Field label={t('What to search')}>
          <textarea
            className={`${fieldClass} resize-y py-2`}
            value={value.query}
            rows={3}
            disabled={preparing}
            maxLength={PUBLIC_SEARCH_QUERY_LIMIT}
            placeholder={t('For example: public holidays in Brazil in 2027')}
            onChange={(event) => onChange({ ...value, query: event.target.value })}
          />
        </Field>
        <Field label={t('Cost limit (USD)')} hint={costRangeText()}>
          <input
            className={fieldClass}
            value={value.cost}
            inputMode="decimal"
            disabled={preparing}
            aria-invalid={costWrong || undefined}
            placeholder={costPlaceholder()}
            onBlur={() => setTouched(true)}
            onChange={(event) => onChange({ ...value, cost: event.target.value })}
          />
        </Field>
      </ModalBody>
      <ModalFooter
        status={
          preparing ? (
            <span role="status" className="flex items-center gap-2">
              <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
              {t('Preparing…')}
            </span>
          ) : (
            failure && (
              <span role="alert" className="text-status-danger">
                {publicSearchFailureText(failure)}
              </span>
            )
          )
        }
      >
        <Button variant="ghost" size="sm" disabled={preparing} onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          disabled={!request || preparing}
          onClick={() => request && onReview(request)}
        >
          {t('Review cost')}
        </Button>
      </ModalFooter>
    </>
  )
}
