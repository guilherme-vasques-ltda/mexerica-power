// Who may be cited in a shared project's conversation: the project's own Agent and the person's own.
import { PROJECT_SEAT } from '../../../shared/mexerica/project-talk'
import { t } from '../../i18n'
import { mexeriquinhaArt } from '../mexeriquinhas'
import { useOwnBots } from '../voice/blocks/use-own-bots'

import type { ChatSpeaker } from '../chat/speaker'

export type TalkAgent = ChatSpeaker

export const projectSeat = (): TalkAgent => ({
  id: PROJECT_SEAT,
  name: t('Bot of the project'),
  avatar: 'base',
})

export function useTalkAgents(teamId: string): TalkAgent[] {
  return useOwnBots(teamId, Boolean(teamId))
    .filter((bot) => !bot.archivedAt && !bot.reservedFromBots && bot.title)
    .map((bot) => ({
      id: bot.sessionId,
      name: bot.title!,
      avatar: mexeriquinhaArt(bot.sessionId, bot.avatar),
      avatarBackground: bot.avatarBackground,
    }))
}
