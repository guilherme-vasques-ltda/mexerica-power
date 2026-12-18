import { botToolsChannels } from './bot-tools'
import { skillLinkChannels } from './skill-links'
import { skillPackChannels } from './skill-packs'
import { whatsappChannels } from './whatsapp'

export { startSkillPackNotices } from './skill-pack-notices'

/** The IPC channels Mexerica adds to the main process, spread into main.ts's. */
export const mexericaChannels = {
  ...skillPackChannels,
  ...skillLinkChannels,
  ...whatsappChannels,
  ...botToolsChannels,
}
