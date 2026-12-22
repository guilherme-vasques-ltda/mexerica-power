import { turnsOfReply } from './turnMatch'
import { turnsVersion, useTurns } from './useCheckpoints'

import type { Message, Tab } from '../../../components/agent/panel/model'

/** The rounds whose files a reply changed on this computer: none when its card does not show. */
export function useReplyTurns(tab: Tab, messageId: Message['id']) {
  const all = useTurns(tab.readOnly ? undefined : tab.sessionId, turnsVersion(tab))

  return turnsOfReply(tab.messages, messageId, all)
}
