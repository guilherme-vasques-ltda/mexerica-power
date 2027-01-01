// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { X } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'
import {
  GroupBotPauseControls,
  GroupBotPauseReview,
} from '../../mexerica/group-bot-pause/GroupBotPause'

import { InviteSection } from './InviteSection'
import { memberPresenceNote } from './presenceReason'
import { agentSessionUrl } from './sessionUrl'
import { GeneralAccessRow } from './ShareAccess'
import {
  AddedReceipt,
  ParticipantList,
  ShareLink,
  TitlebarDragSuspender,
  ShareButtonFace,
} from './ShareCard'

import type { Pickable } from './PersonFace'
import type {
  AgentConversationParticipant,
  ChannelAgent,
  GeneralAccess,
} from '../../api/agent-types'
import type { ReactNode } from 'react'
import type { TeamMember } from '../../types'

export function SessionParticipantsPopup({
  compact,
  onOpenChange,
  sharingDialog,
  added,
  pending,
  undo,
  label,
  teamId,
  sessionId,
  generalAccess,
  canManage,
  channel,
  changeGeneralAccess,
  everyone,
  currentUserId,
  allowReply,
  remove,
  agents,
  participants,
  canPick,
  members,
  retryMembers,
  invitable,
  picked,
  togglePicked,
  invite,
}: {
  compact?: boolean
  onOpenChange: (open: boolean) => void
  sharingDialog: ReactNode
  added: Pickable[] | null
  pending: string | null
  undo: () => void
  label: string
  teamId: string
  sessionId: string
  generalAccess: GeneralAccess
  canManage: boolean
  channel?: { onAgentsChange: () => void }
  changeGeneralAccess: (value: GeneralAccess) => void
  everyone: AgentConversationParticipant[]
  currentUserId: string
  allowReply: (person: AgentConversationParticipant) => void
  remove: (person: AgentConversationParticipant) => void
  agents: ChannelAgent[]
  participants: AgentConversationParticipant[]
  canPick: boolean
  retryMembers?: () => void
  members: TeamMember[] | null
  invitable: Pickable[]
  picked: Pickable[]
  togglePicked: (member: Pickable) => void
  invite: () => void
}) {
  const [open, setOpen] = useState(false)
  const [review, setReview] = useState<ChannelAgent>()
  const show = (value: boolean) => {
    setOpen(value)
    onOpenChange(value)
  }

  return (
    <>
      <Popover.Root open={open} onOpenChange={show}>
        <Popover.Trigger
          className={clsx(
            'titlebar-no-drag flex h-7 flex-shrink-0 items-center gap-2 rounded-md px-1.5',
            'text-[12px] font-medium text-secondary transition-colors',
            'data-[popup-open]:bg-state-selected data-[popup-open]:text-main hover:bg-state-hover hover:text-main',
          )}
          title={label}
          aria-label={label}
        >
          <ShareButtonFace participants={everyone} compact={compact} label={label} />
        </Popover.Trigger>
        <Popover.Portal>
          <TitlebarDragSuspender />
          <Popover.Positioner
            align="end"
            sideOffset={6}
            collisionPadding={12}
            className="z-floating"
          >
            <Popover.Popup
              className={(state) =>
                clsx(
                  't-dropdown w-[320px] rounded-xl border border-line-control/60 bg-surface-raised shadow-[shadow:var(--surface-shadow)] outline-none',
                  state.open && 'is-open',
                  state.transitionStatus === 'ending' && 'is-closing',
                )
              }
              style={{ transformOrigin: 'top right' }}
            >
              {added ? (
                <AddedReceipt
                  added={added}
                  detail={t('They can view and reply')}
                  undoing={pending === 'undo'}
                  onUndo={undo}
                />
              ) : (
                <div className="t-share-in flex flex-col gap-3 p-3">
                  <div className="flex items-center gap-2 px-1">
                    <Popover.Title className="min-w-0 flex-1 truncate text-[13px] font-medium text-main">
                      {label}
                    </Popover.Title>
                    <Popover.Close
                      className="rounded p-0.5 text-tertiary hover:bg-state-hover hover:text-main"
                      aria-label={t('Close')}
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={2} />
                    </Popover.Close>
                  </div>
                  <ShareLink url={agentSessionUrl(teamId, sessionId)}>
                    <GeneralAccessRow
                      value={generalAccess}
                      canManage={canManage && pending === null}
                      chat={channel !== undefined}
                      onChange={changeGeneralAccess}
                    />
                  </ShareLink>
                  <ParticipantList
                    participants={everyone}
                    label={channel ? t('In this chat') : undefined}
                    currentUserId={currentUserId}
                    canManage={canManage}
                    pending={pending}
                    onAllowReply={allowReply}
                    onRemove={remove}
                    presenceNote={memberPresenceNote(agents, currentUserId, participants)}
                    extra={(participant) => {
                      const agent =
                        participant.agent &&
                        agents.find(({ sessionId }) => sessionId === participant.id)

                      return channel && agent?.groupPause ? (
                        <GroupBotPauseControls
                          {...{ teamId, channelId: sessionId, agent }}
                          manage={canManage}
                          refresh={channel.onAgentsChange}
                          openReview={(selected) => {
                            show(false)
                            setReview(selected)
                          }}
                        />
                      ) : null
                    }}
                  />
                  {canPick ? (
                    <InviteSection
                      members={members}
                      retryMembers={retryMembers}
                      invitable={invitable}
                      picked={picked}
                      onToggle={togglePicked}
                      chat={channel !== undefined}
                      pending={pending}
                      onInvite={invite}
                    />
                  ) : (
                    <div className="px-1 text-[12px] text-tertiary">
                      {t('Only the owner can change who has access.')}
                    </div>
                  )}
                </div>
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
        {sharingDialog}
      </Popover.Root>
      {channel && canManage && review && (
        <GroupBotPauseReview
          teamId={teamId}
          channelId={sessionId}
          agent={review}
          onClose={() => setReview(undefined)}
          refresh={channel.onAgentsChange}
        />
      )}
    </>
  )
}
