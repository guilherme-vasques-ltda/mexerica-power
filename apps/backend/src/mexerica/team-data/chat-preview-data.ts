// A team's switches for link previews (MEP-1100) and maps (MEP-1101) in chat, for the registry.
import { chatPreviewSettings } from '../chat-ui/previews-settings'

import type { TeamDataEntry } from './registry'

export const CHAT_PREVIEW_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_chat_preview_settings',
    holds: 'Whether the team shows link previews and maps in chat',
    exported: false,
    why: 'A setting the team chooses again; it is on by default',
    eraseTeam: (teamId) => chatPreviewSettings().deleteOne({ _id: teamId }),
  },
]
