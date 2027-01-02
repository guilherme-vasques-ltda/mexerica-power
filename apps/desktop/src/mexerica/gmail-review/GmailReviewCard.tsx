// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One proposed email waiting for the owner (MEP-805): who sends it, to whom, and its
// subject and text, shown as plain text. Only the subject and the text can be changed;
// the sender and the address are fixed. Approving sends it right away, once.
import clsx from 'clsx'
import { useContext, useEffect, useId, useRef, useState } from 'react'

import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { Button } from '../../components/ui/button'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { locale, t } from '../../i18n'
import { PocketActions } from '../pocket/Pocket'
import { PocketCard } from '../pocket/PocketCard'
import { PocketError } from '../pocket/PocketFacts'

import { fieldText } from './copy'

import type { PendingReview, RecipientSource, Refusal } from './contract'

export type ReviewChoice = 'allow' | 'reject' | { subject: string; body: string }

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })

function moreText(more: number, moreAfter: boolean) {
  if (moreAfter) return t('More than {count} emails waiting', { count: more })

  return more === 1 ? t('1 more email waiting') : t('{count} more emails waiting', { count: more })
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 gap-2">
      <dt className="shrink-0 text-secondary">{label}</dt>
      <dd className="min-w-0 break-all">{value}</dd>
    </div>
  )
}

function AddressSource({ source }: { source: RecipientSource }) {
  const outside = {
    mail: t('Email'),
    page: t('Web page|noun'),
    file: t('File'),
    service: t('Connected service'),
  }
  const labels = [
    ...(source.message ? [t('Your request')] : []),
    ...(source.outside ? [outside[source.outside]] : []),
  ]

  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="text-secondary">{t('Address seen in')}</dt>
      <dd className={source.message ? 'text-main' : 'text-warning'}>
        {labels.length ? labels.join(' · ') : t('Source unknown. Check the address.')}
      </dd>
    </div>
  )
}

function ProvenanceFooter({ stamp }: { stamp: string }) {
  return (
    <div
      data-testid="gmail-review-provenance"
      aria-label={t('Provenance footer (always appended)')}
      className="space-y-1 rounded-lg border border-line-control p-2.5 text-xs text-secondary"
    >
      <p className="font-medium">{t('Provenance footer (always appended)')}</p>
      <pre className="whitespace-pre-wrap break-words font-sans">{stamp}</pre>
    </div>
  )
}

export function GmailReviewCard({
  review,
  more,
  moreAfter,
  busy,
  refusal,
  decide,
}: {
  review: PendingReview
  /** Other emails waiting in this chat. */
  more: number
  /** More are waiting past the ones the server listed. */
  moreAfter: boolean
  busy: boolean
  /** A field the server would not accept, for this review. */
  refusal: Refusal | null
  decide: (choice: ReviewChoice) => void
}) {
  const name = useContext(CardConversationContext)?.name
  const [editing, setEditing] = useState(false)
  const [subject, setSubject] = useState(review.subject)
  const [body, setBody] = useState(review.body)
  const subjectRef = useRef<HTMLInputElement>(null)
  const editRef = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)
  const ids = useId()
  const changed = subject !== review.subject || body !== review.body

  useEffect(() => {
    if (editing) subjectRef.current?.focus()
    else if (wasEditing.current) editRef.current?.focus()
    wasEditing.current = editing
  }, [editing])

  const cancel = () => {
    setSubject(review.subject)
    setBody(review.body)
    setEditing(false)
  }

  return (
    <PocketCard
      aria-busy={busy}
      className="mb-2"
      title={name ? t('{name} needs your OK', { name }) : t('Needs your OK')}
      why={
        <span className="text-main">{t('“{action}”|approval', { action: t('Send email') })}</span>
      }
      note={
        <>
          {t('Approving sends the email right away.')}{' '}
          {t('Expires at {time}', { time: timeOf(review.expiresAt) })}
          {more > 0 && <span className="block">{moreText(more, moreAfter)}</span>}
        </>
      }
    >
      <div className="space-y-2 text-[13px] text-main">
        <dl className="space-y-1">
          <Line label={t('From')} value={review.from} />
          <div className="flex min-w-0 gap-2">
            <dt className="shrink-0 text-secondary">{t('To')}</dt>
            <dd className="min-w-0 break-all">
              <bdi dir="ltr">{review.to}</bdi>
            </dd>
          </div>
          {review.recipientSource && <AddressSource source={review.recipientSource} />}
          {!editing && <Line label={t('Subject')} value={review.subject} />}
        </dl>
        {editing ? (
          <div className="space-y-2">
            <label className="block space-y-1" htmlFor={`${ids}-subject`}>
              <span className="text-secondary">{t('Subject')}</span>
              <InputGroup className={clsx(fieldClass, 'flex h-8 items-center')}>
                <InputGroupInput
                  ref={subjectRef}
                  id={`${ids}-subject`}
                  value={subject}
                  disabled={busy}
                  aria-invalid={refusal?.field === 'subject'}
                  onChange={(event) => setSubject(event.target.value)}
                />
              </InputGroup>
            </label>
            <label className="block space-y-1" htmlFor={`${ids}-body`}>
              <span className="text-secondary">{t('Message')}</span>
              <textarea
                id={`${ids}-body`}
                value={body}
                disabled={busy}
                aria-invalid={refusal?.field === 'body'}
                className={clsx(fieldClass, 'min-h-32 resize-y py-2')}
                onChange={(event) => setBody(event.target.value)}
              />
            </label>
          </div>
        ) : (
          <pre
            aria-label={t('Message')}
            className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line-control bg-surface p-2.5 font-sans text-[13px]"
            tabIndex={0}
          >
            {review.body}
          </pre>
        )}
        {review.provenanceStamp && <ProvenanceFooter stamp={review.provenanceStamp} />}
      </div>
      {refusal && <PocketError>{fieldText(refusal)}</PocketError>}
      <PocketActions>
        {editing ? (
          <>
            <Button
              size="sm"
              type="button"
              disabled={busy || !changed}
              onClick={() => decide({ subject, body })}
            >
              {t('Edit and approve')}
            </Button>
            <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={cancel}>
              {t('Cancel edit')}
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" type="button" disabled={busy} onClick={() => decide('allow')}>
              {t('Approve and send')}
            </Button>
            <Button
              ref={editRef}
              size="sm"
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              {t('Edit')}
            </Button>
          </>
        )}
        <Button
          size="sm"
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => decide('reject')}
        >
          {t('Reject')}
        </Button>
      </PocketActions>
      {busy && (
        <p aria-live="polite" className="mt-2 text-[12.5px] text-secondary">
          {t('Sending…')}
        </p>
      )}
    </PocketCard>
  )
}
