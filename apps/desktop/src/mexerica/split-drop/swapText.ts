import { listedConversation } from '../../components/channels/channelShared'
import { t } from '../../i18n'
import { bergaTitle } from '../berga/summary'
import { getBroadcastMode } from '../broadcast-mode/broadcastStore'

import { shownInPane } from './shownInPane'

import type { WorkspaceStore } from '../../app/workspace/store/workspaceStore'

const NAME_MAX = 32

/** The name of the chat a pane shows, as the sidebar lists it, cut to fit a narrow pane. */
function paneName(store: WorkspaceStore | undefined): string | null {
  const shown = shownInPane(store)

  if (!shown?.sessionId || !shown.teamId) return null
  const chat = listedConversation(shown.teamId, shown.sessionId)
  const name = bergaTitle(chat?.berga, chat?.title || chat?.firstMessage || '').trim()
  const letters = Array.from(name)

  if (letters.length === 0) return null

  return letters.length > NAME_MAX ? `${letters.slice(0, NAME_MAX).join('').trimEnd()}…` : name
}

// Keeps a name's own direction from reordering the sentence around it.
const isolate = (name: string) => `\u2068${name}\u2069`

/** Says which two chats trade places; in presentation mode, or with a name missing, neither. */
export function swapText(
  moving: WorkspaceStore | undefined,
  target: WorkspaceStore | undefined,
): string {
  const first = getBroadcastMode() ? null : paneName(moving)
  const second = first && paneName(target)

  return first && second
    ? t('“{first}” and “{second}” will swap places.', {
        first: isolate(first),
        second: isolate(second),
      })
    : t('These two panes will swap places.')
}
