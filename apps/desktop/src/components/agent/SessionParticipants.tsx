// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import { toast } from '../ui/toast'

import { agentPeople, leaveSession } from './channelPeople'
import { TIMELINE_CHANGED_EVENT, announceTimelineChange } from './panel/timelineEvents'
import { SessionParticipantsPopup } from './SessionParticipantsPopup'
import { ShareButtonFace } from './ShareCard'
import { useComputerSharing } from './useComputerSharing'
import { useJoinableBots } from './useJoinableBots'
import {
  bridgeCall,
  externalMention,
  externalMentionId,
  useExternalBots,
} from '../../mexerica/bot-bridge/useExternalBots'

import type { Pickable } from './PersonFace'
import type {
  AgentConversationParticipant,
  ChannelAgent,
  GeneralAccess,
} from '../../api/agent-types'
import type { ConversationAccessState } from '../../api/window-session-access'
import type { TeamMember } from '../../types'

/**
 * The session's people, and the Share card that decides who else sees it.
 * Whoever may use the session's computer replies, so inviting someone who may
 * not asks to give them use of it. Only the owner changes this.
 */
export function SessionParticipants({
  sessionId,
  teamId,
  currentUserId,
  canManage,
  compact,
  channel,
  onOpenComputers,
}: {
  sessionId: string
  teamId: string
  currentUserId: string
  /** The viewer owns this session, so they decide who has access. */
  canManage: boolean
  /** A narrow pane header: one avatar and no text label. */
  compact?: boolean
  /** A channel: its agents are listed, picked and removed here like any teammate. */
  channel?: { agents: ChannelAgent[]; ownerId: string; onAgentsChange: () => void }
  /** Opens Settings → Computers, where the chat's computer's sharing is managed. */
  onOpenComputers?: () => void
}) {
  // Wait for the whole list before showing actions.
  const [access, apply] = useState<ConversationAccessState | null>(null)
  // Removal leaves their use of the computer as it is; a notice names whoever keeps it.
  const sharing = useComputerSharing({ sessionId, teamId, apply, onOpenComputers }, channel)
  const [members, setMembers] = useState<TeamMember[] | null>(null)
  // Teammates' public Bots may join a chat too, like the viewer's own.
  const addable = useJoinableBots(teamId, currentUserId, channel?.agents ?? [], Boolean(channel))
  const externalBots = useExternalBots(teamId)
  const externalHere = channel?.agents.filter((agent) => agent.externalLinkId) ?? []
  const externalChoices: Pickable[] =
    channel && canManage && channel.ownerId === currentUserId
      ? externalBots.links
          .filter((link) => !link.conversations.some((grant) => grant.channel === sessionId))
          .map((link) => ({
            id: externalMention(link.id),
            name: `${link.name} · ${t('External')} · ${link.account}`,
            email: '',
            agent: {},
            externalLinkId: link.id,
          }))
      : []
  const [picked, setPicked] = useState<Pickable[]>([])
  // Set once an invite lands: the card shows its receipt instead of the picker.
  const [added, setAdded] = useState<Pickable[] | null>(null)
  // 'invite', 'undo', 'access', or the id of the participant being changed.
  const [pending, setPending] = useState<string | null>(null)

  // The pane keys this component by sessionId, so a session switch remounts it
  // and there is no stale list to clear here. An invite from elsewhere (the
  // composer's @mention prompt) announces itself, so the header reloads then.
  useEffect(() => {
    let cancelled = false
    const load = () =>
      api
        .agentGetConversationParticipants(sessionId, teamId)
        .then((result) => {
          if (!cancelled) apply(result)
        })
        .catch((err: unknown) => toast.apiError(t('Failed to load participants'), err))
    const reloadIfThisSession = (event: Event) => {
      if ((event as CustomEvent<string>).detail === sessionId) void load()
    }

    void load()
    window.addEventListener(TIMELINE_CHANGED_EVENT, reloadIfThisSession)

    return () => {
      cancelled = true
      window.removeEventListener(TIMELINE_CHANGED_EVENT, reloadIfThisSession)
    }
  }, [sessionId, teamId])

  const onOpenChange = (open: boolean) => {
    if (!open) return
    setPicked([])
    setAdded(null)
    if (members) return
    api
      .atlasListTeamMembers(teamId)
      .then(setMembers)
      .catch((err: unknown) => toast.apiError(t('Failed to load team members'), err))
  }

  const togglePicked = (member: Pickable) =>
    setPicked((current) =>
      current.some((m) => m.id === member.id)
        ? current.filter((m) => m.id !== member.id)
        : [...current, member],
    )

  const invitePeople = (people: Pickable[], grantComputerUse = false) =>
    people.length > 0
      ? api
          .agentInviteConversationParticipants(
            sessionId,
            teamId,
            people.map((member) => member.id),
            grantComputerUse,
          )
          .then(apply)
      : Promise.resolve()

  const invited = () => {
    setAdded(picked)
    setPicked([])
    channel?.onAgentsChange()
    void externalBots.refresh()
    announceTimelineChange(sessionId)
  }

  // Someone who cannot use the computer yet is invited only once the owner confirms giving it.
  const confirmComputerUse = (people: Pickable[], then: () => void) =>
    sharing.confirmGrant(people.length, () => invitePeople(people, true), then)

  const invite = () => {
    const people = picked.filter((member) => !member.agent)

    if (people.length && (externalHere.length || picked.some((member) => member.externalLinkId))) {
      toast.error(t('External Bots are only available in your private groups for now.'))

      return
    }

    setPending('invite')
    Promise.all([
      invitePeople(people),
      ...picked
        .filter((member) => member.agent)
        .map((agent) =>
          agent.externalLinkId
            ? bridgeCall(teamId, {
                kind: 'attach',
                id: agent.externalLinkId,
                channel: sessionId,
                mode: 'room',
              })
            : api.agentAddChannelAgent(sessionId, teamId, agent.id),
        ),
    ])
      .then(invited)
      .catch(confirmComputerUse(people, invited))
      .finally(() => setPending(null))
  }

  // Inviting a participant who reads only again offers them use of the computer.
  const allowReply = (person: AgentConversationParticipant) => {
    setPending(person.id)
    invitePeople([person])
      .catch(confirmComputerUse([person], () => announceTimelineChange(sessionId)))
      .finally(() => setPending(null))
  }

  const remove = (person: AgentConversationParticipant) => {
    const { id, name } = person
    const failed = (err: unknown) => toast.apiError(t('Failed to remove {name}', { name }), err)

    setPending(id)
    const externalId = externalMentionId(id)

    if (externalId) {
      void bridgeCall(teamId, { kind: 'revoke', id: externalId, channel: sessionId })
        .then(externalBots.refresh)
        .catch(failed)
        .finally(() => setPending(null))

      return
    }
    void (
      id === currentUserId
        ? leaveSession(sessionId, teamId, id).catch(failed)
        : sharing.removeEach([person], failed)
    ).finally(() => setPending(null))
  }

  const changeGeneralAccess = (value: GeneralAccess) => {
    setPending('access')
    api
      .agentSetConversationGeneralAccess(sessionId, teamId, value)
      .then(apply)
      .catch((err: unknown) => toast.apiError(t('Failed to change general access'), err))
      .finally(() => setPending(null))
  }

  const undo = () => {
    if (!added) return
    setPending('undo')
    // Undo takes them out of the chat only; whoever is still in stays on the receipt.
    if (added.some((item) => item.externalLinkId)) {
      void Promise.all(
        added.map((item) =>
          item.externalLinkId
            ? bridgeCall(teamId, { kind: 'revoke', id: item.externalLinkId, channel: sessionId })
            : sharing.removeEach([item], (err) => toast.apiError(t('Failed to undo'), err)),
        ),
      )
        .then(() => {
          setAdded(null)
          channel?.onAgentsChange()
          void externalBots.refresh()
        })
        .catch((err) => toast.apiError(t('Failed to undo'), err))
        .finally(() => setPending(null))

      return
    }
    void sharing
      .removeEach(added, (err) => toast.apiError(t('Failed to undo'), err))
      .then((left) => {
        if (left.length) return setAdded(left)
        setPicked(added)
        setAdded(null)
      })
      .finally(() => setPending(null))
  }

  if (!access || access.shareable === false) return null
  const { participants, generalAccess } = access
  // A channel's agents count as people here, and so do the viewer's own that could join.
  const agents = channel?.agents ?? []
  const everyone = [...participants, ...agentPeople(agents, currentUserId, channel?.ownerId ?? '')]
  // Anyone in a group chat invites people; a Task's owner alone does.
  const canInvite = canManage || channel !== undefined
  const label = channel ? t('Members') : t('Add people')
  const invitable: Pickable[] = [
    ...(canInvite && !externalHere.length
      ? (members ?? []).filter((m) => !participants.some((p) => p.id === m.id))
      : []),
    ...addable,
    ...externalChoices,
  ]
  const canPick = canInvite || addable.length > 0

  return (
    <Popover.Root onOpenChange={onOpenChange}>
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
      <SessionParticipantsPopup
        {...{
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
          invitable,
          picked,
          togglePicked,
          invite,
        }}
      />
      {sharing.dialog}
    </Popover.Root>
  )
}
