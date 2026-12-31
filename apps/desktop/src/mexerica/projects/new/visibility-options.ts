import { t } from '../../../i18n'

import type { ProjectVisibility } from '../contract'

export const visibilityOptions = (): {
  value: ProjectVisibility
  label: string
  text: string
}[] => [
  { value: 'private', label: t('Only me'), text: t('Only you see the project.') },
  {
    value: 'members',
    label: t('People I choose'),
    text: t('You and the people you select see the project.'),
  },
  {
    value: 'team',
    label: t('Everyone in the team'),
    text: t('Everyone in the team sees the project.'),
  },
]
