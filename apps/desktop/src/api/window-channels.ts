// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  GroupQuestion,
  GroupQuestions,
  ScheduledQuestionInput,
} from '../../shared/mexerica/group-questions'
import type { ChannelAgent, ChannelMention } from './agent-types.ts'
import type {
  GroupBotPauseReceipt,
  GroupBotPauseReview,
} from '../../shared/mexerica/group-bot-pause'
import type { ChannelReplyPayload } from './mention-types.ts'
import type { BotGuestChat, BotGuestMessage, TeamDirectoryMember } from './bot-directory-types.ts'
import type {
  MigrationPreview,
  MigrationPick,
  MigrationFailure,
} from '../../shared/mexerica/bot-migration'
import type { EntityRef, ResolvedEntityRef } from './entity-ref-types.ts'
import type {
  BotImportPreview,
  BotImportSelection,
  BotImportStart,
  BotImportTarget,
  BotTemplate,
} from './bot-import-types'

/** Channels: places where people and agents talk. */
export type WindowChannelsApi = {
  agentReadGroupQuestions(teamId: string, groupId: string): Promise<GroupQuestions>
  agentSaveGroupQuestion(
    teamId: string,
    groupId: string,
    input: ScheduledQuestionInput,
  ): Promise<GroupQuestion>
  agentStopGroupQuestion(
    teamId: string,
    groupId: string,
    questionId: string,
  ): Promise<GroupQuestion>
  agentInspectBotMigration(teamId: string): Promise<MigrationPreview | MigrationFailure | null>
  agentStageBotMigration(
    target: BotImportStart,
    id: string,
    pick: MigrationPick,
    newCopy?: boolean,
  ): Promise<BotImportPreview>
  agentDiscardBotMigration(id: string): Promise<void>
  agentGetBotImportStatus(target: BotImportTarget, id: string): Promise<BotImportPreview>
  agentChooseBotImport(
    target: BotImportStart,
    newCopy?: boolean | string,
    template?: { id: string; version: string },
  ): Promise<BotImportPreview | null>
  agentListBotTemplates(): Promise<BotTemplate[]>
  agentApplyBotImport(
    target: BotImportTarget,
    id: string,
    selection: BotImportSelection,
  ): Promise<BotImportPreview>
  agentSaveGrokExportSkill(): Promise<void>
  agentCreateChannel(
    teamId: string,
    group?: boolean,
    title?: string,
  ): Promise<{ sessionId: string }>
  agentCreateBot(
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
  ): Promise<{ sessionId: string; title: string; avatar: string; avatarBackground?: string }>
  agentGetTeamDirectory(teamId: string): Promise<{ members: TeamDirectoryMember[] }>
  agentResolveEntityRefs(teamId: string, refs: EntityRef[]): Promise<{ refs: ResolvedEntityRef[] }>
  agentSetBotPublic(
    sessionId: string,
    teamId: string,
    isPublic: boolean,
  ): Promise<{ public: boolean }>
  agentSetTeammatesMcp(
    sessionId: string,
    teamId: string,
    allowed: boolean,
  ): Promise<{ teammatesMcp: boolean }>
  agentListBotGuestChats(botId: string, teamId: string): Promise<{ chats: BotGuestChat[] }>
  agentReadBotGuestChat(
    botId: string,
    chatId: string,
    teamId: string,
  ): Promise<{ messages: BotGuestMessage[] }>
  agentStartBotOnboarding(
    sessionId: string,
    teamId: string,
    channelId: string,
  ): Promise<{ started: boolean }>
  /** Resolves once that turn ends; read-only, and stopping the wait never stops the turn. */
  agentWaitForRunEnd(args: {
    sessionId: string
    teamId: string
    streamId: string
    postDrafts?: boolean
  }): Promise<void>
  agentStopWaitingForRunEnd(streamId: string): Promise<void>
  agentMakeBot(sessionId: string, teamId: string): Promise<{ avatar: string }>
  agentListChannelMentions(teamId: string): Promise<{ mentions: ChannelMention[] }>
  agentListChannelAgents(channelId: string, teamId: string): Promise<{ agents: ChannelAgent[] }>
  agentReviewGroupBotPause(
    channelId: string,
    teamId: string,
    botId: string,
  ): Promise<GroupBotPauseReview>
  agentChangeGroupBotPause(
    channelId: string,
    teamId: string,
    botId: string,
    receipt?: GroupBotPauseReceipt,
  ): Promise<void>
  agentGetBotChatPlan(channelId: string, teamId: string): Promise<unknown>
  agentGetWorkPlan(sessionId: string, teamId: string): Promise<unknown>
  /** `ownerReadsNoticed`: for a teammate's Bot, once the person saw that its owner can read the chat. */
  agentAddChannelAgent(
    channelId: string,
    teamId: string,
    agentSessionId: string,
    ownerReadsNoticed?: boolean,
  ): Promise<{ agents: ChannelAgent[] }>
  agentRemoveChannelAgent(channelId: string, teamId: string, agentSessionId: string): Promise<void>
  /** The conversations this window is showing: their alerts stay quiet while it is in front. */
  agentSetVisibleSessions(sessionIds: string[]): Promise<void>
  agentNotifyMention(args: {
    messageId: string
    byBot?: boolean
    title: string
    body: string
    sessionId: string
    teamId?: string
    owner?: string
  }): Promise<void>
  agentNotifyBotPost(args: {
    activitySeq: number
    title: string
    body: string
    sessionId: string
    teamId: string
    owner: string
  }): Promise<void>
  agentPostChannelMessage(
    channelId: string,
    teamId: string,
    text: string,
    id: string,
    upload?: string,
    mentions?: string[],
    replyTo?: ChannelReplyPayload,
  ): Promise<{ id: string }>
}
