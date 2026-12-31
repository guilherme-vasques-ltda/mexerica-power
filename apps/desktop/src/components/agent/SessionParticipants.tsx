// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; sharing its state with a channel adds a few lines */
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'
import { participantsQuery } from '../../lib/query/team'
import { useInviteRoster } from '../../mexerica/groups/useInviteRoster'
import { toast } from '../ui/toast'

import { agentPeople, leaveSession } from './channelPeople'
import { TIMELINE_CHANGED_EVENT, announceTimelineChange } from './panel/timelineEvents'
import { SessionParticipantsPopup } from './SessionParticipantsPopup'
import { said, useComputerSharing } from './useComputerSharing'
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

/**
 * The session's people, and the Share card that decides who else sees it.
 * Whoever may use the session's computer replies, so inviting someone who may
 * not asks to give them use of it. Only the owner changes this.
 */
export function SessionParticipants({
  compact,
  ...props
}: ParticipantsProps & { compact?: boolean }) {
  const share = useSessionParticipants(props)

  return share && <SessionParticipantsPopup compact={compact} {...share} />
}

export type ParticipantsProps = {
  sessionId: string
  teamId: string
  currentUserId: string
  /** The viewer owns this session, so they decide who has access. */
  canManage: boolean
  /** A channel: its agents are listed, picked and removed here like any teammate. */
  channel?: {
    agents: ChannelAgent[]
    ownerId: string
    onAgentsChange: () => void
    /** Changes when someone came in or left, so the people are read again. */
    revision?: string
  }
  /** Opens Settings → Computers, where the chat's computer's sharing is managed. */
  onOpenComputers?: () => void
}

/** Who is in the session and what this viewer may change; null until the whole list is here. */
// eslint-disable-next-line react-refresh/only-export-components -- the hook and its card live together
export function useSessionParticipants({
  sessionId,
  teamId,
  currentUserId,
  canManage,
  channel,
  onOpenComputers,
}: ParticipantsProps) {
  // Wait for the whole list before showing actions.
  const [access, setAccess] = useState<ConversationAccessState | null>(null)
  const apply = (next: ConversationAccessState) => {
    setAccess(next)
    queryClient.setQueryData(participantsQuery(teamId, sessionId).queryKey, next)
  }
  // Removal leaves their use of the computer as it is; a notice names whoever keeps it.
  const sharing = useComputerSharing({ sessionId, teamId, apply, onOpenComputers }, channel)
  const [pickerOpen, setPickerOpen] = useState(false)
  const { members, retryMembers } = useInviteRoster(teamId, pickerOpen)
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
      queryClient
        .fetchQuery({ ...participantsQuery(teamId, sessionId), ...NOW, retry: false })
        .then((result) => {
          if (!cancelled) setAccess(result)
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
  }, [sessionId, teamId, channel?.revision])

  const onOpenChange = (open: boolean) => {
    setPickerOpen(open)
    if (!open) return
    setPicked([])
    setAdded(null)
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
            : api.agentAddChannelAgent(sessionId, teamId, agent.id, agent.guest),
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
    const failed = said(t('Failed to remove {name}', { name }))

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
      .catch(said(t('Failed to change general access')))
      .finally(() => setPending(null))
  }

  const undo = () => {
    if (!added) return
    const failed = said(t('Failed to undo'))

    setPending('undo')
    // Undo takes them out of the chat only; whoever is still in stays on the receipt.
    if (added.some((item) => item.externalLinkId)) {
      void Promise.all(
        added.map((item) =>
          item.externalLinkId
            ? bridgeCall(teamId, { kind: 'revoke', id: item.externalLinkId, channel: sessionId })
            : sharing.removeEach([item], failed),
        ),
      )
        .then(() => {
          setAdded(null)
          channel?.onAgentsChange()
          void externalBots.refresh()
        })
        .catch(failed)
        .finally(() => setPending(null))

      return
    }
    void sharing
      .removeEach(added, failed)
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

  return {
    onOpenChange,
    sharingDialog: sharing.dialog,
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
  }
}
