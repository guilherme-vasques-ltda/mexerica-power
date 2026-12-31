// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import type { ScheduledQuestionInput } from '../../shared/mexerica/group-questions'

import type {
  BotImportSelection,
  BotImportStart,
  BotImportTarget,
} from '../../src/api/bot-import-types'
import type { MigrationPick } from '../../shared/mexerica/bot-migration'
import type { EntityRef } from '../../src/api/entity-ref-types'
import type { GroupBotPauseReceipt } from '../../shared/mexerica/group-bot-pause'
import type { ChannelReplyPayload } from '../../shared/mexerica/chat-quote'

export const channelsApi = {
  agentReadGroupQuestions: (teamId: string, groupId: string) =>
    ipcRenderer.invoke('agent:readGroupQuestions', teamId, groupId),
  agentSaveGroupQuestion: (teamId: string, groupId: string, input: ScheduledQuestionInput) =>
    ipcRenderer.invoke('agent:saveGroupQuestion', teamId, groupId, input),
  agentStopGroupQuestion: (teamId: string, groupId: string, questionId: string) =>
    ipcRenderer.invoke('agent:stopGroupQuestion', teamId, groupId, questionId),
  agentInspectBotMigration: (teamId: string) =>
    ipcRenderer.invoke('agent:inspectBotMigration', teamId),
  agentStageBotMigration: (
    target: BotImportStart,
    id: string,
    pick: MigrationPick,
    newCopy?: boolean,
  ) => ipcRenderer.invoke('agent:stageBotMigration', target, id, pick, newCopy),
  agentDiscardBotMigration: (id: string) => ipcRenderer.invoke('agent:discardBotMigration', id),
  agentGetBotImportStatus: (target: BotImportTarget, id: string) =>
    ipcRenderer.invoke('agent:getBotImportStatus', target, id),
  agentChooseBotImport: (
    target: BotImportStart,
    newCopy?: boolean | string,
    template?: { id: string; version: string },
  ) => ipcRenderer.invoke('agent:chooseBotImport', target, newCopy, template),
  agentListBotTemplates: () => ipcRenderer.invoke('agent:listBotTemplates'),
  agentApplyBotImport: (target: BotImportTarget, id: string, selection: BotImportSelection) =>
    ipcRenderer.invoke('agent:applyBotImport', target, id, selection),
  agentSaveGrokExportSkill: () => ipcRenderer.invoke('agent:saveGrokExportSkill'),
  agentCreateChannel: (teamId: string, group?: boolean, title?: string) =>
    ipcRenderer.invoke('agent:createChannel', teamId, group, title),
  agentCreateBot: (
    teamId: string,
    bot?: {
      onboarding?: boolean
      starter?: 'coordinate'
      locale?: string
      title?: string
      avatar?: string
      background?: string
      runtimeId?: string
      agentRuntime?: string
      runtimeLabel?: string
      public?: boolean
    },
  ) => ipcRenderer.invoke('agent:createBot', teamId, bot),
  agentGetTeamDirectory: (teamId: string) => ipcRenderer.invoke('agent:getTeamDirectory', teamId),
  agentResolveEntityRefs: (teamId: string, refs: EntityRef[]) =>
    ipcRenderer.invoke('agent:resolveEntityRefs', teamId, refs),
  agentSetBotPublic: (sessionId: string, teamId: string, isPublic: boolean) =>
    ipcRenderer.invoke('agent:setBotPublic', sessionId, teamId, isPublic),
  agentSetTeammatesMcp: (sessionId: string, teamId: string, allowed: boolean) =>
    ipcRenderer.invoke('agent:setTeammatesMcp', sessionId, teamId, allowed),
  agentListBotGuestChats: (botId: string, teamId: string) =>
    ipcRenderer.invoke('agent:listBotGuestChats', botId, teamId),
  agentReadBotGuestChat: (botId: string, chatId: string, teamId: string) =>
    ipcRenderer.invoke('agent:readBotGuestChat', botId, chatId, teamId),
  agentStartBotOnboarding: (sessionId: string, teamId: string, channelId: string) =>
    ipcRenderer.invoke('agent:startBotOnboarding', sessionId, teamId, channelId),
  agentWaitForRunEnd: (args: {
    sessionId: string
    teamId: string
    streamId: string
    postDrafts?: boolean
  }) => ipcRenderer.invoke('agent:waitForRunEnd', args),
  agentStopWaitingForRunEnd: (streamId: string) =>
    ipcRenderer.invoke('agent:stopWaitingForRunEnd', streamId),
  agentMakeBot: (sessionId: string, teamId: string) =>
    ipcRenderer.invoke('agent:makeBot', sessionId, teamId),
  agentListChannelMentions: (teamId: string) =>
    ipcRenderer.invoke('agent:listChannelMentions', teamId),
  agentListChannelAgents: (channelId: string, teamId: string) =>
    ipcRenderer.invoke('agent:listChannelAgents', channelId, teamId),
  agentReviewGroupBotPause: (channelId: string, teamId: string, botId: string) =>
    ipcRenderer.invoke('agent:reviewGroupBotPause', channelId, teamId, botId),
  agentChangeGroupBotPause: (
    channelId: string,
    teamId: string,
    botId: string,
    receipt?: GroupBotPauseReceipt,
  ) => ipcRenderer.invoke('agent:changeGroupBotPause', channelId, teamId, botId, receipt),
  agentGetBotChatPlan: (channelId: string, teamId: string) =>
    ipcRenderer.invoke('agent:getBotChatPlan', channelId, teamId),
  agentGetWorkPlan: (sessionId: string, teamId: string) =>
    ipcRenderer.invoke('agent:getWorkPlan', sessionId, teamId),
  agentAddChannelAgent: (
    channelId: string,
    teamId: string,
    agentSessionId: string,
    ownerReadsNoticed?: boolean,
  ) =>
    ipcRenderer.invoke(
      'agent:addChannelAgent',
      channelId,
      teamId,
      agentSessionId,
      ownerReadsNoticed,
    ),
  agentRemoveChannelAgent: (channelId: string, teamId: string, agentSessionId: string) =>
    ipcRenderer.invoke('agent:removeChannelAgent', channelId, teamId, agentSessionId),
  agentNotifyMention: (args: {
    messageId: string
    byBot?: boolean
    title: string
    body: string
    sessionId: string
    teamId?: string
    owner?: string
  }) => ipcRenderer.invoke('agent:notifyMention', args),
  agentNotifyBotPost: (args: {
    activitySeq: number
    title: string
    body: string
    sessionId: string
    teamId: string
    owner: string
  }) => ipcRenderer.invoke('agent:notifyBotPost', args),
  agentPostChannelMessage: (
    channelId: string,
    teamId: string,
    text: string,
    id: string,
    upload?: string,
    mentions?: string[],
    replyTo?: ChannelReplyPayload,
  ) =>
    ipcRenderer.invoke(
      'agent:postChannelMessage',
      channelId,
      teamId,
      text,
      id,
      upload,
      mentions,
      replyTo,
    ),
}
