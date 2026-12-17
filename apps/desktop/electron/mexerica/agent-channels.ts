// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { adminChannels } from './admin'
import { connectAiChannels } from './connect-ai'
import { consultationChannels } from './consultations'
import { engineChannels } from './engine-choice'
import { deviceAppsChannels } from './device-apps'
import { deviceAppsLocalChannels } from './device-apps-local'
import { messageQueueChannels } from './message-queue'
import { reactionChannels } from './reactions'
import { sessionRecentsChannels } from './session-recents'
import { taskPlanChannels } from './task-plan'
import { visionChannels } from './vision'
import { workspaceChannels } from './workspace-choice'

/** The agent IPC channels Mexerica adds, spread into the app's (main.ts). */
export const mexericaAgentChannels = {
  ...visionChannels,
  ...messageQueueChannels,
  ...taskPlanChannels,
  ...adminChannels,
  ...reactionChannels,
  ...sessionRecentsChannels,
  ...connectAiChannels,
  ...consultationChannels,
  ...engineChannels,
  ...workspaceChannels,
  ...deviceAppsChannels,
  ...deviceAppsLocalChannels(),
}
