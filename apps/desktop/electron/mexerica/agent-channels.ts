// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { adminChannels } from './admin'
import { botTopicsChannels } from './bot-topics'
import { chatImageChannels } from './chat-images'
import { connectAiChannels } from './connect-ai'
import { deviceAppsChannels } from './device-apps'
import { deviceAppsLocalChannels } from './device-apps-local'
import { engineChannels } from './engine-choice'
import { googleAccessChannels } from './google-access-ipc'
import { boxIdleChannels } from './box-idle'
import { machineMemoryChannels } from './machine-memory'
import { messageQueueChannels } from './message-queue'
import { metaImageChannels } from './meta-image-ipc'
import { piConnectionChannels } from './pi-connections'
import { publicSearchChannels } from './public-search'
import { reactionChannels } from './reactions'
import { sessionRecentsChannels } from './session-recents'
import { sharedTaskChannels } from './shared-tasks'
import { supportChannels } from './support'
import { taskPlanChannels } from './task-plan'
import { planFirstChannels } from './plan-first'
import { turnPauseChannels } from './turn-pause'
import { visionChannels } from './vision'

/** The agent IPC channels Mexerica adds, spread into the app's (main.ts). */
export const mexericaAgentChannels = {
  ...visionChannels,
  ...chatImageChannels,
  ...metaImageChannels,
  ...publicSearchChannels,
  ...messageQueueChannels,
  ...planFirstChannels,
  ...turnPauseChannels,
  ...machineMemoryChannels,
  ...boxIdleChannels,
  ...taskPlanChannels,
  ...sharedTaskChannels,
  ...adminChannels,
  ...reactionChannels,
  ...supportChannels,
  ...sessionRecentsChannels,
  ...botTopicsChannels,
  ...connectAiChannels,
  ...piConnectionChannels,
  ...engineChannels,
  ...googleAccessChannels,
  ...deviceAppsChannels,
  ...deviceAppsLocalChannels(),
}
