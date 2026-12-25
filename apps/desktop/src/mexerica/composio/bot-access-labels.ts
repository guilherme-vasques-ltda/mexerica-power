import { t } from '../../i18n'

export const botAccessModes = () => [
  { value: 'all' as const, label: t('All Bots') },
  { value: 'selected' as const, label: t('Selected Bots') },
]
