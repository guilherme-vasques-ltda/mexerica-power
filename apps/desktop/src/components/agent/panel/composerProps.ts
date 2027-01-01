import type { ComposerOverlays } from './ComposerOverlays'
import type { ChatImageScope } from '../../../../shared/mexerica/chat-images'
import type { AgentConversation, AgentSlackThread, LocalAgentSessionInfo } from '../../../api'
import type { RuntimeExecution } from '../../../lib/runtimeExecution'
import type { ComposerSend } from './composerMentionChips'
import type { ComposerRecall } from './composerRecall'
import type { CredentialSelectorControl } from './credentialSections'
import type { AgentPromptSeed } from './model'
import type { ModelControl } from './ModelSelector'
import type { RuntimeControl } from './RuntimeSelector'
import type { OfflineComposer } from './offlineCompose'
import type { ModelSession } from './useSessionConfig'
import type { ViewOnlyNotice } from './viewOnlyNotice'
import type { ReactNode } from 'react'
import type { useComposerMentions } from './useComposerMentions'

export type ComposerProps = {
  variant?: 'compact' | 'hero'
  newChat?: boolean // a new chat fixes an unusable agent by picking another
  onSend: ComposerSend
  onLocalCommand?: (text: string, attachments: number) => boolean | null
  /** Sends the first eligible queued message when Cmd/Ctrl+Enter is pressed on an empty composer. */
  onSendFirstQueued?: () => void
  outbox?: OfflineComposer
  onStop: () => void
  /** Something is ahead of this person (canStopTurn); without it, what the runtime can cancel. */
  canStop?: boolean
  runtimeState?: RuntimeExecution
  queueWhileAwaitingApproval?: boolean
  executing?: boolean
  readOnly?: boolean
  /** While `readOnly`: why, and the viewer's way on, beside the read-only copy. */
  readOnlyNotice?: Partial<ViewOnlyNotice> & { reason?: string }
  activitySource?: AgentConversation['activitySource']
  slackThread?: AgentSlackThread | null
  credentialSelector?: CredentialSelectorControl
  runtimeControl?: RuntimeControl
  modelSession?: ModelSession
  videoDestination?: 'turn' | 'topic' | 'blocked' | { channelId: string }
  /** Mexerica: why the conversation's model cannot be changed here; shown in place of the picker's choices. */
  modelLocked?: string
  /** Model settings for a conversation that does not exist yet. */
  newConversationModelControl?: ModelControl
  /** Auto Mode ↔ Bypass Permissions picker; absent while the conversation has no session. */
  bypassControl?: { active: boolean | undefined; onSelect: (bypass: boolean) => void }
  pendingSeed?: AgentPromptSeed | null
  onSeedConsumed?: () => void
  autoFocus?: boolean
  /** Docked sidebar variant: matches the left content card's larger radius. */
  sidebar?: boolean
  // Panel-level drag-and-drop: the whole chat panel is the drop zone, and the composer publishes
  // its attach handler here so the panel routes a drop to whichever composer is visible.
  dropRegisterRef?: { current: ((dt: DataTransfer) => void) | null }
  /** Where this composer's unsent text is kept; see composerDraftKey. */
  draftKey?: string
  conversationLabel?: string
  voiceVisible?: boolean
  onOpenConversation?: () => void
  /** Continue a local Claude Code / Codex session on the selected agent. Only
   *  the new-conversation composer has one; elsewhere the session list keeps
   *  attaching the log as a file. */
  onImportSession?: (session: LocalAgentSessionInfo, withChildren?: boolean) => void
  /** Turns on @teammate mentions; with a session, mentioned outsiders get an
   *  invite prompt after sending. */
  mentionScope?: Parameters<typeof useComposerMentions>[2]
  /** Mexerica: the person's own saved conversation, for Create or edit images. */
  imageScope?: ChatImageScope
  placeholder?: string
  promptSuggestion?: string | null
  promptSuggestionId?: string
  nextPrompt?: import('../../../../shared/mexerica/next-prompt').NextPromptCapability
  /** Mexerica: suggested replies to the Bot's newest message (MEP-1770). */
  replies?: import('../../../mexerica/next-prompt/replies').ReplyOffer
  onReplyReady?: (draftKey: string | undefined) => void
  recall?: ComposerRecall
  agentMenu?: [boolean, (open: boolean) => void] // the panel's, for a failed turn's Switch runtime
  workspaceControl?: ReactNode
  planControl?: ReactNode
  /** Beside the attach button: in a channel, who will answer what is being written. */
  hint?: ReactNode
  /** Mexerica: the computer, access and plan controls sit under the box, beside the AI picker. */
  controlsBelow?: boolean
  queued?: ReactNode // what waits to send: under the banners above the composer, not behind them
} & Pick<Parameters<typeof ComposerOverlays>[0], 'aboveStatus'>
