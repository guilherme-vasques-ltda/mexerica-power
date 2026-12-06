import { botToolsChannels } from './bot-tools'
import { skillPackChannels } from './skill-packs'
import { whatsappChannels } from './whatsapp'

export { startSkillPackNotices } from './skill-pack-notices'

/** The IPC channels Mexerica adds to the main process, spread into main.ts's. */
export const mexericaChannels = {
  ...skillPackChannels,
  ...whatsappChannels,
  ...botToolsChannels,
}
