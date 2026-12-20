import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import type { SupportEdits } from '../../../shared/mexerica/support'

const HIDDEN =
  /\[(?:•••|REDACTED:[^\]]+|link with sign-in|e-mail|CPF|CNPJ|card number|IP address|phone|hidden)\]/gu
const HIDDEN_PART =
  /^\[(?:•••|REDACTED:[^\]]+|link with sign-in|e-mail|CPF|CNPJ|card number|IP address|phone|hidden)\]$/u

/** The card's title and what it promises about what leaves. */
export function CardHeading({ cleaned }: { cleaned: boolean }) {
  return (
    <div>
      <h3 className="text-[16px] font-semibold leading-[23px] tracking-[-0.01em] text-main">
        {t('Send to the Mexerica team|support report')}
      </h3>
      <p className="text-[12.5px] text-secondary">
        {cleaned
          ? t(
              'This is exactly what will be sent. Your name in folders, passwords in links and keys were already removed.|support report',
            )
          : t(
              'This is exactly what will be sent. Secrets and personal data were hidden.|support report',
            )}
      </p>
    </div>
  )
}

/** A report's text with each masked placeholder as a small neutral chip. */
export function MaskedText({ text }: { text: string }) {
  return (
    <>
      {text.split(new RegExp(`(${HIDDEN.source})`, 'gu')).map((part, index) =>
        HIDDEN_PART.test(part) ? (
          <span
            key={index}
            className="rounded bg-surface-sunken px-1 py-0.5 text-[12px] text-secondary"
          >
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  )
}

/** The editable title, description and steps of an open report card. */
export function SupportReportFields({
  draft,
  onChange,
}: {
  draft: SupportEdits
  onChange: (draft: SupportEdits) => void
}) {
  return (
    <>
      <label className="flex flex-col gap-1 text-[12px] text-tertiary">
        {t('Title|support report')}
        <input
          className={inputClasses}
          value={draft.title}
          maxLength={200}
          onChange={(event) => onChange({ ...draft, title: event.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-[12px] text-tertiary">
        {t('Description|support report')}
        <textarea
          className={`${inputClasses} h-24 py-2`}
          value={draft.description}
          maxLength={20_000}
          onChange={(event) => onChange({ ...draft, description: event.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-[12px] text-tertiary">
        {t('Steps|support report')}
        <textarea
          className={`${inputClasses} h-20 py-2`}
          value={draft.steps}
          maxLength={10_000}
          onChange={(event) => onChange({ ...draft, steps: event.target.value })}
        />
      </label>
    </>
  )
}
