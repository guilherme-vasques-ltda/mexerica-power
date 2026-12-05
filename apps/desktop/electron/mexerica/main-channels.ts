import { messageQueueChannels } from './message-queue'
import { skillPackChannels } from './skill-packs'

export { startSkillPackNotices } from './skill-pack-notices'

/** The IPC channels Mexerica adds to the main process, spread into main.ts's. */
export const mexericaChannels = { ...messageQueueChannels, ...skillPackChannels }
