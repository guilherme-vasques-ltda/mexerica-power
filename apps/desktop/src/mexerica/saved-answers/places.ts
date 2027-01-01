import { locale, t } from '../../i18n'

import type { SavedAnswerScope, UsedSavedAnswer } from '../../../shared/mexerica/saved-answers'

export type PlaceNames = { agent?: string; project?: string }

/** How a place is named in a line: the Agent's name, the project's, or the team. */
export function placeLabel(scope: SavedAnswerScope, names: PlaceNames) {
  if (scope === 'team') return t('Team')
  if (scope === 'agent') return names.agent ?? t('This Agent')

  return names.project ? t('Project {name}', { name: names.project }) : t('Project')
}

export function placeChoice(scope: SavedAnswerScope, names: PlaceNames) {
  if (scope === 'agent')
    return {
      title: t('This Agent'),
      detail: names.agent
        ? t('Only {name}, in all your conversations.', { name: names.agent })
        : undefined,
    }
  if (scope === 'project')
    return {
      title: t('This project'),
      detail: names.project
        ? t('Agents in the {name} project.', { name: names.project })
        : undefined,
    }

  return { title: t('Team'), detail: t('All Agents in the team.') }
}

export const whyNot = (scope: SavedAnswerScope) =>
  scope === 'project'
    ? t('Only people who can edit this project.')
    : t('Only people who can change team instructions.')

export const neverForLine = () =>
  t(
    'Not used for approval, payment, sending, access or passwords. Those requests always come back to you.',
  )

function changedBy(
  { keptBy: keeper, editedBy }: Pick<UsedSavedAnswer, 'keptBy' | 'editedBy'>,
  userId: string,
) {
  if (!editedBy || editedBy.userId === keeper.userId) return ''
  if (editedBy.userId === userId) return t('Changed by you')

  return editedBy.name
    ? t('Changed by {name}', { name: editedBy.name })
    : t('Changed by someone else')
}

/** Who kept it and when, and who rewrote it since when that was someone else. */
export function keptBy(
  answer: Pick<UsedSavedAnswer, 'keptBy' | 'editedBy' | 'createdAt'>,
  userId: string,
) {
  const date = new Date(answer.createdAt).toLocaleDateString(locale)
  const { name } = answer.keptBy
  let kept = name ? t('Kept by {name} on {date}', { name, date }) : t('Kept on {date}', { date })

  if (answer.keptBy.userId === userId) kept = t('Kept by you on {date}', { date })

  return [kept, changedBy(answer, userId)].filter(Boolean).join(' · ')
}
