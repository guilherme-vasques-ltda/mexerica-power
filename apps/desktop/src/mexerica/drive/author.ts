import { t } from '../../i18n/index.ts'

import type { DriveChoices } from './contract'

/** Who wrote a version or comment: a name, never the id of someone no longer in the team. */
export function authorName({ users, bots }: DriveChoices, author: string) {
  const known = [...users, ...bots].find(({ id }) => id === author)?.name

  return known ?? (/^[\da-f-]{24,36}$/u.test(author) ? t('Former member') : author)
}
