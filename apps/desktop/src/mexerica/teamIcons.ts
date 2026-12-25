import {
  Briefcase,
  Building2,
  GraduationCap,
  House,
  Store,
  Trophy,
  User,
  Users,
} from 'lucide-react'

import { t } from '../i18n/index.ts'

import type { LucideIcon } from 'lucide-react'

export type TeamIconId = 'person' | 'team' | 'office' | 'work' | 'shop' | 'home' | 'study' | 'sport'

export type TeamIconOption = {
  id: TeamIconId
  /** The text in the app's language. */
  label: () => string
  Icon: LucideIcon
}

/**
 * The discreet icons a team can pick instead of uploading an image. The first
 * is the default: a team with no image shows it in the top bar.
 */
export const TEAM_ICONS: readonly TeamIconOption[] = [
  { id: 'person', label: () => t('Person'), Icon: User },
  { id: 'team', label: () => t('Team'), Icon: Users },
  { id: 'office', label: () => t('Office'), Icon: Building2 },
  { id: 'work', label: () => t('Work'), Icon: Briefcase },
  { id: 'shop', label: () => t('Shop'), Icon: Store },
  { id: 'home', label: () => t('Home'), Icon: House },
  { id: 'study', label: () => t('Study'), Icon: GraduationCap },
  { id: 'sport', label: () => t('Sport'), Icon: Trophy },
]

export const DEFAULT_TEAM_ICON = TEAM_ICONS[0]

/**
 * The stroke the picked icon is drawn in: a neutral warm grey that reads on
 * both themes' surfaces, since the server keeps one image for every device.
 */
export const TEAM_ICON_STROKE = '#8C7B6C'
