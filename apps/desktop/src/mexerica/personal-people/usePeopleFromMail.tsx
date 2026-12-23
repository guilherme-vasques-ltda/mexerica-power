import { MailSearch } from 'lucide-react'
import { useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { useMailState } from '../mail/queries'

import { PeopleFromMail } from './PeopleFromMail'

import type { PeopleScope, Person } from './contract'

/** The way in, only on a server that keeps a contact and has E-mail. */
export function usePeopleFromMail(
  scope: PeopleScope,
  people: readonly Person[],
  offline: boolean,
  extras: boolean,
) {
  const [open, setOpen] = useState(false)
  const offered = Boolean(useMailState(scope).data) && extras

  return {
    findButton: offered && (
      <IconButton
        label={t('Find people in email')}
        icon={<MailSearch aria-hidden />}
        disabled={offline}
        onClick={() => setOpen(true)}
      />
    ),
    findPeople: offered ? () => setOpen(true) : undefined,
    findDialog: open && (
      <PeopleFromMail
        scope={scope}
        people={people}
        offline={offline}
        onClose={() => setOpen(false)}
      />
    ),
  }
}
