import { X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { parseGuests } from './googleEventForm'

/** The other guests by e-mail: add one or more at a time, remove any. */
export function GuestsField({
  guests,
  disabled,
  onChange,
}: {
  guests: string[]
  disabled: boolean
  onChange: (guests: string[]) => void
}) {
  const [typed, setTyped] = useState('')

  function add() {
    const found = parseGuests(typed)

    if (!found) {
      toast.error(t('Check the e-mail addresses'), t('Separate each address with a comma.'))

      return
    }
    onChange([...new Set([...guests, ...found])])
    setTyped('')
  }

  return (
    <div className="space-y-1.5">
      <span className="block text-sm text-main">{t('Guests')}</span>
      <div className="flex gap-2">
        <InputGroup className={`${fieldClass} flex h-8 min-w-0 flex-1 items-center`}>
          <InputGroupInput
            type="email"
            multiple
            aria-label={t('Guest e-mail')}
            placeholder="ana@example.com"
            value={typed}
            disabled={disabled}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              if (typed.trim()) add()
            }}
          />
        </InputGroup>
        <Button variant="secondary" size="sm" disabled={disabled || !typed.trim()} onClick={add}>
          {t('Invite')}
        </Button>
      </div>
      {guests.length > 0 && (
        <ul aria-label={t('Guests')} className="flex flex-wrap gap-1.5">
          {guests.map((email) => (
            <li
              key={email}
              className="flex min-w-0 items-center gap-1 rounded-md border border-line-control py-0.5 pl-2 pr-0.5 text-xs text-primary"
            >
              <span className="min-w-0 truncate">{email}</span>
              <IconButton
                size="sm"
                label={t('Remove {email}', { email })}
                icon={<X aria-hidden />}
                disabled={disabled}
                onClick={() => onChange(guests.filter((guest) => guest !== email))}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
