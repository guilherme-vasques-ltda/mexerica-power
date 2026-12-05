import { deviceAppsChannels } from './device-apps'
import { messageQueueChannels } from './message-queue'
import { reactionChannels } from './reactions'

/** The agent IPC channels Mexerica adds, spread into the app's (main.ts). */
export const mexericaAgentChannels = {
  ...messageQueueChannels,
  ...reactionChannels,
  ...deviceAppsChannels,
}
