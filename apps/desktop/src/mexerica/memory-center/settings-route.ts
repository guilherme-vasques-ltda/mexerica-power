// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { t } from '../../i18n/index.ts'

export const MEMORY_SETTINGS_SECTION = 'workspace.memories'

const labels = {
  personal: t('Memories'),
  'personal-instructions': t('Personal instructions'),
  preferences: t('Preferences'),
  team: t('Memories'),
  'team-instructions': t('Team instructions'),
  notebooks: t('Notebooks'),
  reviews: t('Reviews'),
  methods: t('Methods'),
  projects: t('Projects'),
  'saved-answers': t('Saved answers'),
}

export type MemorySettingsTab = keyof typeof labels
export const memoryTabLabel = (tab: MemorySettingsTab) => labels[tab]
export const memoryTabTarget = (tab: MemorySettingsTab) =>
  tab === 'personal' ? MEMORY_SETTINGS_SECTION : `${MEMORY_SETTINGS_SECTION}#${tab}`

export function resolveMemorySettings(key: string): MemorySettingsTab | undefined {
  if (key === 'preferences.instructions') return 'personal-instructions'
  if (key === 'workspace.instructions') return 'team-instructions'
  if (key === MEMORY_SETTINGS_SECTION) return 'personal'
  if (!key.startsWith(`${MEMORY_SETTINGS_SECTION}#`)) return
  const tab = key.slice(MEMORY_SETTINGS_SECTION.length + 1)

  return Object.hasOwn(labels, tab) ? (tab as MemorySettingsTab) : 'personal'
}

export function memorySettingsSearchTargets() {
  return [
    {
      key: memoryTabTarget('personal-instructions'),
      keywords: [labels['personal-instructions'], t('My preferences')],
    },
    {
      key: memoryTabTarget('team-instructions'),
      keywords: [labels['team-instructions'], t('Instructions')],
    },
    {
      key: memoryTabTarget('personal'),
      keywords: [labels.personal, t('Personal'), t('Personal information')],
    },
    { key: memoryTabTarget('team'), keywords: [t('Team shared')] },
    ...(['notebooks', 'reviews', 'methods', 'preferences'] as const).map((tab) => ({
      key: memoryTabTarget(tab),
      keywords: [labels[tab]],
    })),
  ]
}
