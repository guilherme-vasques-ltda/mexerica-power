// The sections of the panel beside a project's chat, in order. A new one is a line here, its address in
// address.ts and its panel in ProjectHome.tsx; one with nothing to show yet stays out.
import { t } from '../../../i18n'

import type { ProjectPlace } from './address'

export type SectionId = Exclude<ProjectPlace['screen'], 'chat'>

export const SECTIONS: { id: SectionId; label: () => string; place: ProjectPlace }[] = [
  { id: 'work', label: () => t('Tasks'), place: { screen: 'work' } },
  { id: 'context', label: () => t('Context'), place: { screen: 'context', tab: 'overview' } },
  { id: 'library', label: () => t('Library|project'), place: { screen: 'library' } },
  { id: 'members', label: () => t('Members'), place: { screen: 'members' } },
]
