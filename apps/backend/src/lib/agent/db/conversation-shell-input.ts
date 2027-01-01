// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ConversationTriggerRun } from '../conversation-trigger-run'
import type { ConversationTimelineEvent } from './timeline-events'
import type { ReadGrants } from './access'
import type { AgentClientMeta, AgentConversation, AgentCredentialAccess } from './shared'

export type ConversationShellInput = {
  botTopicOf?: string
  botTopicInstructions?: string
  botTopicModel?: NonNullable<AgentConversation['botTopicModel']>
  sessionId: string
  userId: string
  teamId?: string
  title: string
  /** The title was chosen for it, not taken from what the person wrote. */
  titleChosen?: true
  firstMessage: string
  locale?: string
  provider?: string
  source?: string
  /**
   * The trigger that fired this conversation, when one did. Write-once by
   * construction — it lives in `metadata`, which only $setOnInsert touches —
   * because every later turn (the agent's own, or a teammate continuing the
   * run from the Trigger page) arrives without trigger context and would
   * otherwise erase the only link back to the Trigger.
   */
  trigger?: ConversationTriggerRun
  client?: AgentClientMeta
  credentialAccess?: AgentCredentialAccess
  agentRuntime?: NonNullable<AgentConversation['agentRuntime']>
  runtimeId?: string
  runtimeLabel?: string
  initialModel?: string
  parentSessionId?: string
  webhookId?: string
  delegation?: NonNullable<AgentConversation['delegation']>
  originChannelIds?: string[]
  /** Mexerica (MEP-1783): the stop points a job keeps from the run that opened it. */
  jobStopPoints?: string[]
  /** A thread's parent, whose readers it copies in place of what its source starts with. */
  parentGrants?: ReadGrants
  kind?: 'channel'
  importedGroup?: { lead?: string }
  /** Created as a Bot: its face, and a name the title generator leaves alone. */
  instructions?: string
  botStarter?: 'coordinate'
  botOnboarding?: 'pending'
  bot?: {
    avatar: string
    visualOnlyAvatar?: true
    background?: string
    public?: boolean
    /** Mexerica (MEP-1574): born reserved from other Bots. */
    reserved?: true
    /** Mexerica (MEP-1974): the project this is the own Bot of. */
    projectBotOf?: string
    /** Mexerica (MEP-1954): its owner made it in the signed-in app. */
    madeByOwner?: true
    migratedBot?: true
    change: ConversationTimelineEvent
  }
  workspace?: NonNullable<AgentConversation['workspace']>
  /** Mexerica: born with content of the person's Chrome (chrome-extension/model-lock.ts). */
  readChrome?: boolean
  /** Mexerica (MEP-1974): opened by a project's own Bot, it is born in that project. */
  projectWork?: { projectId: string; botId: string }
}
