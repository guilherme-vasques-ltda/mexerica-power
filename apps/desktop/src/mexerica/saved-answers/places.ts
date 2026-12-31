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

export function keptBy(answer: Pick<UsedSavedAnswer, 'keptBy' | 'createdAt'>, userId: string) {
  const date = new Date(answer.createdAt).toLocaleDateString(locale)

  if (answer.keptBy.userId === userId) return t('Kept by you on {date}', { date })

  return answer.keptBy.name
    ? t('Kept by {name} on {date}', { name: answer.keptBy.name, date })
    : t('Kept on {date}', { date })
}
