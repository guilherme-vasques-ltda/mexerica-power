import { ClipboardCheck } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { MenuItem } from '../../components/ui/menu'
import { t } from '../../i18n'
import { useAgentAvatarPick } from '../../lib/agentAvatarChoices'

import { useBotInterviewOffered } from './offer'
import { openBotInterview } from './open'

import type { BotInterviewRequest } from './open'

/** In the Bot's details, for its owner. */
export function InterviewButton(bot: BotInterviewRequest) {
  if (!useBotInterviewOffered(bot.teamId)) return null

  return (
    <Button variant="secondary" size="sm" onClick={() => openBotInterview(bot)}>
      <ClipboardCheck aria-hidden className="size-3.5" />
      {t('Interview')}
    </Button>
  )
}

/** In the menu of a conversation, when it is the person's own Bot. */
export function InterviewMenuItem(bot: BotInterviewRequest) {
  const isBot = Boolean(useAgentAvatarPick(bot.sessionId))
  const offered = useBotInterviewOffered(bot.teamId)

  if (!isBot || !offered) return null

  return (
    <MenuItem
      icon={<ClipboardCheck className="h-3.5 w-3.5" />}
      onClick={() => openBotInterview(bot)}
    >
      {t('Interview Bot')}
    </MenuItem>
  )
}
