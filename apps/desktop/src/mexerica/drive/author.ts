import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import type { DriveChoices } from './contract'

/** Who wrote a version or comment: a name, never the id of someone no longer in the team. */
export function useAuthorName({ users, bots }: DriveChoices) {
  // The choices are who a document can be shared with, so they leave this person out.
  const me = useCurrentUser()

  return (author: string) => {
    if (author === me?.id) return me.name || me.username
    const known = [...users, ...bots].find(({ id }) => id === author)?.name

    return known ?? (/^[\da-f-]{24,36}$/u.test(author) ? t('Former member') : author)
  }
}
