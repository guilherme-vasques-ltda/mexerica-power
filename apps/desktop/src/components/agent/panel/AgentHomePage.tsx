// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { projectName } from '../../../lib/taskProjects'

import { Composer } from './Composer'
import { useComposerOverlay } from './composerOverlay'
import { AgentHomeAnimation, DelayedPanelReveal } from './homeAnimation'
import { HomeGithubButton } from './HomeGithubButton'
import { homeGreeting } from './textUtils'

import type { LocalAgentSessionInfo } from '../../../api'
import type { ComposerSend } from './composerMentionChips'
import type { CredentialSelectorControl } from './credentialSections'
import type { AgentPromptSeed } from './model'
import type { ModelControl } from './ModelSelector'
import type { OfflineComposer } from './offlineCompose'
import type { RuntimeControl } from './RuntimeSelector'
import type { ReactNode } from 'react'

export function AgentHomePage({
  onSend,
  onStop,
  credentialSelector,
  runtimeControl,
  newConversationModelControl,
  bypassControl,
  pendingSeed,
  onSeedConsumed,
  autoFocusComposer = false,
  dropRegisterRef,
  teamId,
  draftKey,
  conversationLabel,
  voiceVisible,
  shown = true,
  newChatRequest = 0,
  userName,
  project,
  projectLabel,
  workspaceControl,
  cloudStatus,
  planControl,
  projectRules,
  continueSessions,
  onImportSession,
  isTeamAdmin = false,
  outbox,
  queued,
}: {
  onSend: ComposerSend
  onStop: () => void
  /** Mexerica (MEP-796): whether a first message may be held for its offline computer. */
  outbox?: OfflineComposer
  /** First messages waiting on this device, above the composer (MEP-725). */
  queued?: ReactNode
  credentialSelector?: CredentialSelectorControl
  runtimeControl?: RuntimeControl
  /** Default-model picker for the runtime this conversation will start on —
   *  there is no session yet to read a live model list from. */
  newConversationModelControl?: ModelControl
  bypassControl?: { active: boolean; onSelect: (bypass: boolean) => void }
  pendingSeed?: AgentPromptSeed | null
  onSeedConsumed?: () => void
  autoFocusComposer?: boolean
  dropRegisterRef?: { current: ((dt: DataTransfer) => void) | null }
  /** Whether the page is in view; each time it comes back, the entrance replays. */
  shown?: boolean
  newChatRequest?: number
  /** Scopes the composer's mentions. Undefined outside a team. */
  teamId?: string
  /** Where the composer's unsent text is kept; see newChatDraftKey. */
  draftKey?: string
  conversationLabel?: string
  voiceVisible?: boolean
  /** The signed-in user's display name, greeted by its first word. */
  userName?: string
  /** The project the task starts in, named instead of the greeting. */
  project?: string | null
  projectLabel?: string
  workspaceControl?: ReactNode
  cloudStatus?: ReactNode
  planControl?: ReactNode
  projectRules?: ReactNode
  /** Offers the Claude Code and Codex conversations of this computer. */
  continueSessions?: ReactNode
  /** Continue a local Claude Code / Codex session on the selected agent. */
  onImportSession?: (session: LocalAgentSessionInfo, withChildren?: boolean) => void
  /** Administrators can make their home layout the team default. */
  isTeamAdmin?: boolean
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [composer, setComposer] = useState<HTMLDivElement | null>(null)
  // The hero already clears 20px; reserve only the notice reaching above that gap.
  const noticeRoom = useComposerOverlay(composer)

  useLayoutEffect(() => {
    if (shown && scrollRef.current) scrollRef.current.scrollTop = 0
  }, [shown, newChatRequest])

  const onConnectAgent = runtimeControl?.onConnectAgent

  return (
    // A size container, so the block above can measure half of what is visible.
    <div
      ref={scrollRef}
      className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden scrollbar-thin selectable [container-type:size]"
    >
      <div className="flex min-h-full flex-col px-6 pb-8">
        {/* Exactly half the visible height, bottom-aligned: the composer's
            bottom edge sits on the page's middle, and everything else hangs
            below it and scrolls. */}
        <div className="mx-auto flex min-h-[50cqh] w-full max-w-[820px] flex-col justify-end">
          <AgentHomeAnimation
            key={project ?? ''}
            shown={shown}
            title={
              project
                ? t('New task in {name}', { name: projectLabel ?? projectName(project) })
                : homeGreeting(userName)
            }
          />
          <DelayedPanelReveal>
            {cloudStatus}
            <div ref={setComposer} className="relative" style={{ marginTop: noticeRoom }}>
              <div className="relative z-10">
                <Composer
                  variant="hero"
                  newChat
                  workspaceControl={workspaceControl}
                  planControl={planControl}
                  onSend={onSend}
                  outbox={outbox}
                  queued={queued}
                  onStop={onStop}
                  credentialSelector={credentialSelector}
                  runtimeControl={runtimeControl}
                  newConversationModelControl={newConversationModelControl}
                  bypassControl={bypassControl}
                  pendingSeed={pendingSeed}
                  onSeedConsumed={onSeedConsumed}
                  autoFocus={autoFocusComposer && shown}
                  dropRegisterRef={dropRegisterRef}
                  draftKey={draftKey}
                  conversationLabel={conversationLabel}
                  voiceVisible={voiceVisible}
                  onImportSession={onImportSession}
                  mentionScope={teamId ? { teamId } : undefined}
                />
              </div>
            </div>
          </DelayedPanelReveal>
        </div>
        <div className="mx-auto w-full max-w-[820px] pb-3">
          {projectRules}
          <DelayedPanelReveal>
            {continueSessions}
            {teamId && isTeamAdmin && !onConnectAgent && !runtimeControl?.loading && (
              <HomeGithubButton teamId={teamId} />
            )}
          </DelayedPanelReveal>
        </div>
      </div>
    </div>
  )
}
