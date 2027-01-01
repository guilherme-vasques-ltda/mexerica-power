import { MessageCircleQuestion } from 'lucide-react'

import { t } from '../../i18n/index.ts'

import type { PaletteCommand } from '../../components/session-search/paletteCommands'

export const QUICK_QUESTION_ID = 'mexerica:quick-question'

export const QUICK_QUESTION_COMMAND: PaletteCommand = {
  id: QUICK_QUESTION_ID,
  label: t('Quick question'),
  group: 'Actions',
  icon: MessageCircleQuestion,
}
