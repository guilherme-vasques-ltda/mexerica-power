// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow } from 'electron'

import * as agent from '../agent'
import {
  readGroupQuestions,
  saveGroupQuestion,
  stopGroupQuestion,
} from '../agent/group-questions.ts'
import {
  inspectBotMigration,
  stageBotMigration,
  discardBotMigration,
} from '../mexerica/bot-migration/ipc.ts'
import { refreshNoticeSilence } from '../mexerica/notice-silence.ts'

import type {
  BotImportSelection,
  BotImportStart,
  BotImportTarget,
} from '../../src/api/bot-import-types'
import type { MigrationPick } from '../../shared/mexerica/bot-migration'
import type { EntityRef } from '../../src/api/entity-ref-types'
import type { GroupBotPauseReceipt } from '../../shared/mexerica/group-bot-pause'
import type { ChannelReplyPayload } from '../../shared/mexerica/chat-quote'
import type { IpcMainInvokeEvent } from 'electron'

// Channels: places where people and agents talk.
export const agentChannelChannels = {
  'agent:readGroupQuestions': (_e: unknown, ...args: Parameters<typeof readGroupQuestions>) =>
    readGroupQuestions(...args),
  'agent:saveGroupQuestion': (_e: unknown, ...args: Parameters<typeof saveGroupQuestion>) =>
    saveGroupQuestion(...args),
  'agent:stopGroupQuestion': (_e: unknown, ...args: Parameters<typeof stopGroupQuestion>) =>
    stopGroupQuestion(...args),
  'agent:inspectBotMigration': (_e: unknown, teamId: string) => inspectBotMigration(teamId),
  'agent:stageBotMigration': (
    _e: unknown,
    target: BotImportStart,
    id: string,
    pick: MigrationPick,
    newCopy?: boolean,
  ) => stageBotMigration(target, id, pick, newCopy),
  'agent:discardBotMigration': (_e: unknown, id: string) => discardBotMigration(id),
  'agent:getBotImportStatus': (_e: unknown, target: BotImportTarget, id: string) =>
    agent.getBotImportStatus(target, id),
  'agent:chooseBotImport': (
    _e: unknown,
    target: BotImportStart,
    newCopy?: boolean | string,
    template?: { id: string; version: string; name?: string },
  ) => agent.chooseBotImport(target, newCopy, template),
  'agent:listBotTemplates': () => agent.listBotTemplates(),
  'agent:applyBotImport': (
    _e: unknown,
    target: BotImportTarget,
    id: string,
    selection: BotImportSelection,
  ) => agent.applyBotImport(target, id, selection),
  'agent:saveGrokExportSkill': () => agent.saveGrokExportSkill(),
  'agent:createChannel': (_e: unknown, teamId: string, group?: boolean, title?: string) =>
    agent.createChannel(teamId, group, title),
  'agent:createBot': (_e: unknown, teamId: string, bot?: agent.NewBot) =>
    agent.createBot(teamId, bot),
  'agent:getTeamDirectory': (_e: unknown, teamId: string) => agent.getTeamDirectory(teamId),
  'agent:resolveEntityRefs': (_e: unknown, teamId: string, refs: EntityRef[]) =>
    agent.resolveEntityRefs(teamId, refs),
  'agent:setBotPublic': (_e: unknown, sessionId: string, teamId: string, isPublic: boolean) =>
    agent.setBotPublic(sessionId, teamId, isPublic),
  'agent:setTeammatesMcp': (_e: unknown, sessionId: string, teamId: string, allowed: boolean) =>
    agent.setTeammatesMcp(sessionId, teamId, allowed),
  'agent:listBotGuestChats': (_e: unknown, botId: string, teamId: string) =>
    agent.listBotGuestChats(botId, teamId),
  'agent:readBotGuestChat': (_e: unknown, botId: string, chatId: string, teamId: string) =>
    agent.readBotGuestChat(botId, chatId, teamId),
  'agent:startBotOnboarding': (_e: unknown, sessionId: string, teamId: string, channelId: string) =>
    agent.startBotOnboarding(sessionId, teamId, channelId),
  'agent:makeBot': (_e: unknown, sessionId: string, teamId: string) =>
    agent.makeBot(sessionId, teamId),
  'agent:listChannelMentions': (_e: unknown, teamId: string) => agent.listChannelMentions(teamId),
  'agent:notifyMention': async (
    e: IpcMainInvokeEvent,
    args: {
      messageId: string
      byBot?: boolean
      title: string
      body: string
      sessionId: string
      teamId?: string
      owner?: string
    },
  ) => {
    const parentWindow = BrowserWindow.fromWebContents(e.sender)

    await refreshNoticeSilence()
    agent.notifyMention({ ...args, parentWindow })
  },
  'agent:notifyBotPost': async (
    e: IpcMainInvokeEvent,
    args: {
      activitySeq: number
      title: string
      body: string
      sessionId: string
      teamId: string
      owner: string
    },
  ) => {
    const parentWindow = BrowserWindow.fromWebContents(e.sender)

    await refreshNoticeSilence()
    agent.notifyBotPost({ ...args, parentWindow })
  },
  'agent:listChannelAgents': (_e: unknown, channelId: string, teamId: string) =>
    agent.listChannelAgents(channelId, teamId),
  'agent:reviewGroupBotPause': (_e: unknown, channelId: string, teamId: string, botId: string) =>
    agent.reviewGroupBotPause(channelId, teamId, botId),
  'agent:changeGroupBotPause': (
    _e: unknown,
    channelId: string,
    teamId: string,
    botId: string,
    receipt?: GroupBotPauseReceipt,
  ) => agent.changeGroupBotPause(channelId, teamId, botId, receipt),
  'agent:getBotChatPlan': (_e: unknown, channelId: string, teamId: string) =>
    agent.getBotChatPlan(channelId, teamId),
  'agent:getWorkPlan': (_e: unknown, sessionId: string, teamId: string) =>
    agent.getWorkPlan(sessionId, teamId),
  'agent:addChannelAgent': (
    _e: unknown,
    channelId: string,
    teamId: string,
    agentId: string,
    ownerReadsNoticed?: boolean,
  ) => agent.addChannelAgent(channelId, teamId, agentId, ownerReadsNoticed === true),
  'agent:removeChannelAgent': (_e: unknown, channelId: string, teamId: string, agentId: string) =>
    agent.removeChannelAgent(channelId, teamId, agentId),
  'agent:postChannelMessage': (
    _e: unknown,
    channelId: string,
    teamId: string,
    text: string,
    id: string,
    upload?: string,
    mentions?: string[],
    replyTo?: ChannelReplyPayload,
  ) => agent.postChannelMessage(channelId, teamId, text, id, upload, mentions, replyTo),
}
