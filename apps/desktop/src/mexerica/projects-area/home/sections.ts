// The pages of a project's settings, in order. One with nothing to show yet stays out.
import { BookOpen, FileText, Folder, KeyRound, SlidersHorizontal, Users } from 'lucide-react'

import { t } from '../../../i18n'

import type { SettingsPlace } from './address'
import type { LucideIcon } from 'lucide-react'

export type SectionId = 'general' | 'context' | 'library' | 'vault' | 'members' | 'wiki'

export const SECTIONS: {
  id: SectionId
  Icon: LucideIcon
  label: () => string
  place: SettingsPlace
}[] = [
  {
    id: 'general',
    Icon: SlidersHorizontal,
    label: () => t('General'),
    place: { screen: 'settings' },
  },
  {
    id: 'context',
    Icon: FileText,
    label: () => t('Context'),
    place: { screen: 'context', tab: 'overview' },
  },
  { id: 'library', Icon: Folder, label: () => t('Library|project'), place: { screen: 'library' } },
  { id: 'vault', Icon: KeyRound, label: () => t('Vault'), place: { screen: 'vault' } },
  { id: 'members', Icon: Users, label: () => t('Members'), place: { screen: 'members' } },
  {
    id: 'wiki',
    Icon: BookOpen,
    label: () => t('Wiki'),
    place: { screen: 'context', tab: 'wiki' },
  },
]

export function sectionOf(place: SettingsPlace): SectionId {
  if (place.screen === 'settings') return 'general'

  return place.screen === 'context' && place.tab === 'wiki' ? 'wiki' : place.screen
}
