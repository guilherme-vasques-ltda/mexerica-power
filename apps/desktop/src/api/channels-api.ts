// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { receiveAgentAvatars } from '../lib/agentAvatarChoices.ts'

import type { ChannelReplyPayload } from './mention-types.ts'

export const channelsApi = {
  agentInspectBotMigration: (teamId: string) => window.api.agentInspectBotMigration(teamId),
  agentStageBotMigration: (...args: Parameters<typeof window.api.agentStageBotMigration>) =>
    window.api.agentStageBotMigration(...args),
  agentDiscardBotMigration: (id: string) => window.api.agentDiscardBotMigration(id),
  agentGetBotImportStatus: (...args: Parameters<typeof window.api.agentGetBotImportStatus>) =>
    window.api.agentGetBotImportStatus(...args),
  agentChooseBotImport: (...args: Parameters<typeof window.api.agentChooseBotImport>) =>
    window.api.agentChooseBotImport(...args),
  agentListBotTemplates: () => window.api.agentListBotTemplates(),
  agentApplyBotImport: (...args: Parameters<typeof window.api.agentApplyBotImport>) =>
    window.api.agentApplyBotImport(...args),
  agentSaveGrokExportSkill: () => window.api.agentSaveGrokExportSkill(),
  agentCreateChannel: (teamId: string, group?: boolean, title?: string) =>
    window.api.agentCreateChannel(teamId, group, title),
  agentCreateBot: (teamId: string, bot?: Parameters<typeof window.api.agentCreateBot>[1]) =>
    window.api.agentCreateBot(teamId, bot),
  agentGetTeamDirectory: (teamId: string) => window.api.agentGetTeamDirectory(teamId),
  agentResolveEntityRefs: (...args: Parameters<typeof window.api.agentResolveEntityRefs>) =>
    window.api.agentResolveEntityRefs(...args),
  agentSetBotPublic: (sessionId: string, teamId: string, isPublic: boolean) =>
    window.api.agentSetBotPublic(sessionId, teamId, isPublic),
  agentSetTeammatesMcp: (sessionId: string, teamId: string, allowed: boolean) =>
    window.api.agentSetTeammatesMcp(sessionId, teamId, allowed),
  agentListBotGuestChats: (botId: string, teamId: string) =>
    window.api.agentListBotGuestChats(botId, teamId),
  agentReadBotGuestChat: (botId: string, chatId: string, teamId: string) =>
    window.api.agentReadBotGuestChat(botId, chatId, teamId),
  agentStartBotOnboarding: (sessionId: string, teamId: string, channelId: string) =>
    window.api.agentStartBotOnboarding(sessionId, teamId, channelId),
  agentMakeBot: (sessionId: string, teamId: string) => window.api.agentMakeBot(sessionId, teamId),
  agentListChannelMentions: (teamId: string) => window.api.agentListChannelMentions(teamId),
  agentNotifyMention: (args: Parameters<typeof window.api.agentNotifyMention>[0]) =>
    window.api.agentNotifyMention(args),
  agentNotifyBotPost: (args: Parameters<typeof window.api.agentNotifyBotPost>[0]) =>
    window.api.agentNotifyBotPost(args),
  // A chat's agents carry their faces for every member, so a teammate's Bot posts with its own.
  agentListChannelAgents: async (channelId: string, teamId: string) => {
    const requestedAt = Date.now()
    const listed = await window.api.agentListChannelAgents(channelId, teamId)

    receiveAgentAvatars(listed.agents, requestedAt)

    return listed
  },
  agentReviewGroupBotPause: (...args: Parameters<typeof window.api.agentReviewGroupBotPause>) =>
    window.api.agentReviewGroupBotPause(...args),
  agentChangeGroupBotPause: (...args: Parameters<typeof window.api.agentChangeGroupBotPause>) =>
    window.api.agentChangeGroupBotPause(...args),
  agentGetBotChatPlan: (channelId: string, teamId: string) =>
    window.api.agentGetBotChatPlan(channelId, teamId),
  agentGetWorkPlan: (sessionId: string, teamId: string) =>
    window.api.agentGetWorkPlan(sessionId, teamId),
  agentAddChannelAgent: (
    channelId: string,
    teamId: string,
    agentSessionId: string,
    ownerReadsNoticed?: boolean,
  ) => window.api.agentAddChannelAgent(channelId, teamId, agentSessionId, ownerReadsNoticed),
  agentRemoveChannelAgent: (channelId: string, teamId: string, agentSessionId: string) =>
    window.api.agentRemoveChannelAgent(channelId, teamId, agentSessionId),
  agentPostChannelMessage: (
    channelId: string,
    teamId: string,
    text: string,
    id: string,
    upload?: string,
    mentions?: string[],
    replyTo?: ChannelReplyPayload,
  ) => window.api.agentPostChannelMessage(channelId, teamId, text, id, upload, mentions, replyTo),
}
