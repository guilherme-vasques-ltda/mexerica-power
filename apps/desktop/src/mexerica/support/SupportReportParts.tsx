import clsx from 'clsx'
import { useId } from 'react'

import { HIDDEN } from '../../../shared/mexerica/support'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import type { SupportEdits } from '../../../shared/mexerica/support'

const SPLIT = new RegExp(`(${HIDDEN.source})`, 'u')

const HIDDEN_LABELS: { pattern: RegExp; label: () => string }[] = [
  { pattern: /^\[e-mail\]$/u, label: () => t('hidden e-mail|support report') },
  { pattern: /^\[REDACTED:[^\]]+\]$/u, label: () => t('hidden key|support report') },
  { pattern: /^\[link with sign-in\]$/u, label: () => t('hidden sign-in link|support report') },
  { pattern: /^\[phone\]$/u, label: () => t('hidden phone|support report') },
  { pattern: /^\[CPF\]$/u, label: () => t('hidden CPF|support report') },
  { pattern: /^\[CNPJ\]$/u, label: () => t('hidden CNPJ|support report') },
  { pattern: /^\[card number\]$/u, label: () => t('hidden card|support report') },
  { pattern: /^\[IP address\]$/u, label: () => t('hidden address|support report') },
]

function hiddenLabel(part: string): string {
  return (
    HIDDEN_LABELS.find(({ pattern }) => pattern.test(part))?.label() ??
    t('hidden data|support report')
  )
}

/** The card's title and what it promises about what leaves. */
export function CardHeading({
  cleaned,
  editing,
  hasHidden,
}: {
  cleaned: boolean
  editing: boolean
  hasHidden: boolean
}) {
  return (
    <div>
      <h3 className="text-[16px] font-semibold leading-[23px] tracking-[-0.01em] text-main">
        {t('Send to the Mexerica team|support report')}
      </h3>
      <p className="text-[12.5px] text-secondary">
        {editing
          ? t(
              'Edit the text. Before sending, Mexerica hides passwords, keys and personal data again.|support report',
            )
          : cleaned
            ? t(
                'This is exactly what will be sent. Your name in folders, passwords in links and keys were already removed.|support report',
              )
            : t(
                'This is exactly what will be sent. Secrets and personal data were hidden.|support report',
              )}
      </p>
      {editing && hasHidden && (
        <p className="mt-1 text-[12.5px] text-secondary">
          {t('Text in brackets marks what was hidden. You can leave it as is.|support report')}
        </p>
      )}
    </div>
  )
}

/** A report's text with each masked placeholder as a small neutral chip. */
export function MaskedText({ text }: { text: string }) {
  return (
    <>
      {text.split(SPLIT).map((part, index) => {
        if (index % 2 === 0) return <span key={index}>{part}</span>
        const label = hiddenLabel(part)

        return (
          <span
            key={index}
            title={label}
            className="rounded border border-line-control bg-surface-sunken px-0.5 py-0.5 text-[12px] text-secondary"
          >
            {label}
          </span>
        )
      })}
    </>
  )
}

/** The editable title, description and steps of an open report card. */
export function SupportReportFields({
  draft,
  onChange,
  titleProblem,
  descriptionProblem,
}: {
  draft: SupportEdits
  onChange: (draft: SupportEdits) => void
  titleProblem: string | null
  descriptionProblem: string | null
}) {
  const id = useId()
  const titleProblemId = `${id}-title`
  const descriptionProblemId = `${id}-description`
  const warning = '!border-status-warning focus:!border-status-warning'

  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-[12px] text-tertiary">
        {t('Title|support report')}
        <input
          className={clsx(inputClasses, titleProblem && warning)}
          aria-invalid={titleProblem ? true : undefined}
          aria-describedby={titleProblem ? titleProblemId : undefined}
          value={draft.title}
          maxLength={200}
          onChange={(event) => onChange({ ...draft, title: event.target.value })}
        />
        {titleProblem && (
          <span id={titleProblemId} className="text-[12px] text-status-warning">
            {titleProblem}
          </span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-[12px] text-tertiary">
        {t('Description|support report')}
        <textarea
          className={clsx(
            inputClasses,
            '!h-auto min-h-[6rem] max-h-64 resize-none overflow-y-auto py-2 [field-sizing:content]',
            descriptionProblem && warning,
          )}
          aria-invalid={descriptionProblem ? true : undefined}
          aria-describedby={descriptionProblem ? descriptionProblemId : undefined}
          value={draft.description}
          maxLength={20_000}
          onChange={(event) => onChange({ ...draft, description: event.target.value })}
        />
        {descriptionProblem && (
          <span id={descriptionProblemId} className="text-[12px] text-status-warning">
            {descriptionProblem}
          </span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-[12px] text-tertiary">
        {t('Steps (optional)|support report')}
        <textarea
          className={clsx(
            inputClasses,
            '!h-auto min-h-[4.5rem] resize-none py-2 [field-sizing:content]',
          )}
          value={draft.steps}
          maxLength={10_000}
          onChange={(event) => onChange({ ...draft, steps: event.target.value })}
        />
      </label>
    </div>
  )
}
