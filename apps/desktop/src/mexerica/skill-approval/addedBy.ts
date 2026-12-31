// Who proposed a waiting skill change and when, as the queue and the conversation say it.
import { locale, t } from '../../i18n'

import type { PendingSkill } from './contract'
import type { TeamMember } from '../../types'

export function addedBy(
  skill: Pick<PendingSkill, 'kind' | 'requestedBy' | 'requestedAt' | 'byBot'>,
  members: Pick<TeamMember, 'id' | 'name'>[],
): string {
  const name =
    members.find((member) => member.id === skill.requestedBy)?.name ?? t('a former member')
  const when = skill.requestedAt
    ? new Date(skill.requestedAt).toLocaleString(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : ''

  if (skill.kind === 'edit')
    return skill.byBot
      ? t('Changed by a Bot for {name} · {when}', { name, when })
      : t('Changed by {name} · {when}', { name, when })

  return skill.byBot
    ? t('Added by a Bot for {name} · {when}', { name, when })
    : t('Added by {name} · {when}', { name, when })
}
