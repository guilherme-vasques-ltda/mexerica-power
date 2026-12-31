import { useId } from 'react'

import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

/** The longest role the server keeps. */
const MAX = 60

/** One line on what a Bot does, shown under its name in channels. */
export function BotRoleField({
  value,
  onChange,
}: {
  value: string
  onChange: (role: string) => void
}) {
  const id = useId()

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[12px] font-medium text-secondary">
        {t('Role')}
      </label>
      <input
        id={id}
        maxLength={MAX}
        value={value}
        placeholder={t('Accounts and deadlines')}
        aria-describedby={`${id}-help`}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault()
        }}
        className={`${fieldClass} h-9`}
      />
      <p id={`${id}-help`} className="text-[12px] text-tertiary">
        {t('In a few words, what it does. Everyone sees it under its name in channels.')}
      </p>
    </div>
  )
}
