import { botPackageChannels } from './bot-packages/channels'
import { botPacksChannels } from './bot-packs'
import { botToolsChannels } from './bot-tools'
import { chatPreviewChannels } from './chat-previews'
import { computerUseChannels } from './computer-use-channels'
import { outsideCheckChannels } from './outside-check'
import { imageChannels } from './images'
import { videoFrameChannels } from './video-frame'
import { reservedBotChannels } from './reserved-bots'
import { specialistChannels } from './specialists'
import { planStatusChannels } from './plan-status'
import { researchChannels } from './research'
import { skillAlertChannels } from './skill-alerts'
import { skillCheckupChannels } from './skill-checkup'
import { skillTrialChannels } from './skill-trial'
import { skillApprovalChannels } from './skill-approval'
import { skillLinkChannels } from './skill-links'
import { skillPackChannels } from './skill-packs'
import { skillsDiscoverChannels } from './skills-discover'
import { usageDataChannels } from './usage-data/channels'
import { whatsappChannels } from './whatsapp'

export { startCalendlyNotices } from './calendly-notices'
export { startSkillPackNotices } from './skill-pack-notices'

/** The IPC channels Mexerica adds to the main process, spread into main.ts's. */
export const mexericaChannels = {
  ...skillPackChannels,
  ...skillAlertChannels,
  ...skillCheckupChannels,
  ...skillTrialChannels,
  ...skillLinkChannels,
  ...skillsDiscoverChannels,
  ...skillApprovalChannels,
  ...chatPreviewChannels,
  ...whatsappChannels,
  ...botToolsChannels,
  ...reservedBotChannels,
  ...specialistChannels,
  ...botPacksChannels,
  ...botPackageChannels,
  ...planStatusChannels,
  ...computerUseChannels,
  ...researchChannels,
  ...outsideCheckChannels,
  ...imageChannels,
  ...usageDataChannels,
  ...videoFrameChannels,
}
