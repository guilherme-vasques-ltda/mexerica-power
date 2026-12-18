import { botToolsChannels } from './bot-tools'
import { computerUseChannels } from './computer-use-channels'
import { skillLinkChannels } from './skill-links'
import { skillPackChannels } from './skill-packs'
import { skillsDiscoverChannels } from './skills-discover'
import { whatsappChannels } from './whatsapp'

export { startSkillPackNotices } from './skill-pack-notices'

/** The IPC channels Mexerica adds to the main process, spread into main.ts's. */
export const mexericaChannels = {
  ...skillPackChannels,
  ...skillLinkChannels,
  ...skillsDiscoverChannels,
  ...whatsappChannels,
  ...botToolsChannels,
  ...computerUseChannels,
}
