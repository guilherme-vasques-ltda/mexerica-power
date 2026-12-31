import { MessageCircleQuestion } from 'lucide-react'

import { MenuItem } from '../../components/ui/menu'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { openQuickQuestion } from './open.ts'
import { useQuickQuestionOffered } from './useQuickQuestionOffer.ts'

export function QuickQuestionMenuItem({ teamId }: { teamId: string }) {
  const offered = useQuickQuestionOffered(teamId, useCurrentUser()?.id ?? '')

  if (!offered) return null

  return (
    <MenuItem
      icon={<MessageCircleQuestion className="size-3.5" />}
      onClick={() => openQuickQuestion(teamId)}
    >
      {t('Quick question')}
    </MenuItem>
  )
}
