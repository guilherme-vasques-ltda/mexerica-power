import { t } from '../../i18n'

export function ChoiceGroup({
  name,
  label,
  value,
  options,
}: {
  name: string
  label: string
  value: string
  options: (readonly [string, string])[]
}) {
  return (
    <div className="personal-task-choice" role="radiogroup" aria-label={label}>
      <span>{label}</span>
      {options.map(([option, text]) => (
        <label key={option}>
          <input type="radio" name={name} value={option} defaultChecked={value === option} />
          {text}
        </label>
      ))}
    </div>
  )
}

export function DiscardNotice({ discard, keep }: { discard: () => void; keep: () => void }) {
  return (
    <div className="personal-task-notice" role="alert">
      <p>{t('Discard the unsaved changes to this task?')}</p>
      <button type="button" onClick={discard}>
        {t('Discard changes')}
      </button>
      <button type="button" data-task-focus="" onClick={keep}>
        {t('Keep editing')}
      </button>
    </div>
  )
}
