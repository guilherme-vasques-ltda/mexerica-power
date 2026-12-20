// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One proposed email waiting for the owner (MEP-805): who sends it, to whom, and its
// subject and text, shown as plain text. Only the subject and the text can be changed;
// the sender and the address are fixed. Approving sends it right away, once.
import clsx from 'clsx'
import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { locale, t } from '../../i18n'

import { fieldText } from './copy'

import type { PendingReview, Refusal } from './contract'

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

function ProvenanceFooter({ stamp }: { stamp: string }) {
  return (
    <div
      data-testid="gmail-review-provenance"
      aria-label={t('Provenance footer (always appended)')}
      className="space-y-1 rounded border border-subtle bg-subtle/40 p-2 text-xs text-secondary"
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
    <section
      role="group"
      aria-label={t('Gmail review')}
      aria-busy={busy}
      className="mb-2 space-y-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm"
    >
      <p className="font-medium">{t('Send email')}</p>
      <dl className="space-y-1">
        <Line label={t('From')} value={review.from} />
        <Line label={t('To')} value={review.to} />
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
          className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded border border-subtle p-2 font-sans text-xs"
          tabIndex={0}
        >
          {review.body}
        </pre>
      )}
      {review.provenanceStamp && <ProvenanceFooter stamp={review.provenanceStamp} />}
      {refusal && (
        <p role="alert" className="text-error">
          {fieldText(refusal)}
        </p>
      )}
      <p className="text-xs text-secondary">
        {t('Approving sends the email right away.')}{' '}
        {t('Expires at {time}', { time: timeOf(review.expiresAt) })}
      </p>
      {more > 0 && <p className="text-xs text-secondary">{moreText(more, moreAfter)}</p>}
      <div className="flex flex-wrap gap-2">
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
      </div>
      {busy && (
        <p aria-live="polite" className="text-xs text-secondary">
          {t('Sending…')}
        </p>
      )}
    </section>
  )
}
