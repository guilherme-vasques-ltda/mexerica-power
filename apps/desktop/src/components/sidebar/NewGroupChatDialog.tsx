// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Loader2, Users } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import {
  bridgeCall,
  externalMention,
  useExternalBots,
} from '../../mexerica/bot-bridge/useExternalBots'
import { GuestNotice } from '../../mexerica/guest-bot/GuestNotice'
import { addableAgents, teammateBots } from '../agent/channelPeople'
import { PersonFace } from '../agent/PersonFace'
import type { Pickable } from '../agent/PersonFace'
import { TeammatePicker } from '../agent/TeammatePicker'
import { useTeamDirectory } from '../agent/useTeamDirectory'
import { openChatWithBot } from '../channels/botChannel'
import { markChannel } from '../channels/channelKind'
import { Modal } from '../Modal'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

/**
 * "New Group Chat": a name and who is in it, and nothing exists until Create.
 * An empty name leaves the chat called by its members, as the backend names it.
 * One Bot and no one else, unnamed, is a 1:1 chat with that Bot instead (#5683).
 */
export function NewGroupChatDialog({
  teamId,
  onClose,
  onCreated,
}: {
  teamId: string
  onClose: () => void
  onCreated: (sessionId: string) => void
}) {
  const viewerId = useCurrentUser()?.id ?? ''
  const [name, setName] = useState('')
  const [members, setMembers] = useState<Pickable[] | null>(null)
  const [picked, setPicked] = useState<Pickable[]>([])
  const [busy, setBusy] = useState(false)
  const externalBots = useExternalBots(teamId)

  useEffect(() => {
    api
      .atlasListTeamMembers(teamId)
      .then(setMembers)
      .catch((err: unknown) => toast.apiError(t('Failed to load team members'), err))
  }, [teamId])

  const directory = useTeamDirectory(teamId)
  // The viewer is in every chat they make; their own Bots and teammates' public ones may join it too.
  const invitable = [
    ...(members ?? []).filter((member) => member.id !== viewerId),
    ...addableAgents(teamId, viewerId, []),
    ...teammateBots(directory, viewerId, []),
    ...externalBots.links.map((bot) => ({
      id: externalMention(bot.id),
      name: `${bot.name} · ${t('External')} · ${bot.account}`,
      email: '',
      agent: {},
      externalLinkId: bot.id,
    })),
  ]
  const only = picked.length === 1 ? picked[0] : undefined
  const directBot = only?.agent && !name.trim() ? only : undefined

  const groupNotice = picked.some(
    (member) => member.agent && !member.guest && !member.externalLinkId,
  )
    ? t(
        'Adding your Bot lets everyone here talk to it. Anything that needs approval still waits for you in its own chat.',
      )
    : t(
        'Everyone here sees each message and decides for themselves whether to reply, as in any group chat.',
      )

  const toggle = (member: Pickable) =>
    setPicked((current) =>
      current.some((m) => m.id === member.id)
        ? current.filter((m) => m.id !== member.id)
        : [...current, member],
    )

  async function create() {
    setBusy(true)
    try {
      if (directBot) {
        const link = externalBots.links.find((item) => item.id === directBot.externalLinkId)
        const existing = link?.conversations.find((item) => item.kind === 'direct')
        const sessionId = directBot.externalLinkId
          ? (existing?.channel ??
            (await api.agentCreateChannel(teamId, false, link?.name ?? directBot.name)).sessionId)
          : await openChatWithBot(teamId, directBot.id, directBot.guest)

        if (directBot.externalLinkId && !existing) {
          await bridgeCall(teamId, {
            kind: 'attach',
            id: directBot.externalLinkId,
            channel: sessionId,
            mode: 'direct',
          })
          await externalBots.refresh()
        }

        onCreated(sessionId)

        return
      }
      const people = picked.filter((member) => !member.agent).map((member) => member.id)

      if (people.length && picked.some((member) => member.externalLinkId)) {
        toast.error(t('External Bots are only available in your private groups for now.'))
        setBusy(false)

        return
      }
      const { sessionId } = await api.agentCreateChannel(teamId, true, name.trim())

      markChannel(sessionId)
      // The chat exists now: a member who fails to join is added later from Share.
      await Promise.all([
        people.length > 0
          ? api.agentInviteConversationParticipants(sessionId, teamId, people, false)
          : undefined,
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
      ]).catch((err: unknown) => toast.apiError(t('Failed to add teammates'), err))
      await externalBots.refresh()
      onCreated(sessionId)
    } catch (err) {
      toast.apiError(t('Could not create the group chat'), err, {
        fallback: t('Check your connection and try again.'),
      })
      setBusy(false)
    }
  }

  return (
    <Modal open title={t('New Group Chat')} appearance="prompt" width={440} onClose={onClose}>
      <form
        className="titlebar-no-drag flex flex-col gap-3 px-5 pt-1 pb-5"
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy) void create()
        }}
      >
        <div className="flex items-center gap-3">
          <div aria-hidden className="flex shrink-0 items-center">
            {!picked.length && <Users className="mx-1 size-6 text-tertiary" />}
            {picked.slice(0, 3).map((person) => (
              <PersonFace
                key={person.id}
                person={person}
                size={32}
                className="rounded-full ring-2 ring-surface-sheet not-first:-ms-2"
              />
            ))}
            {picked.length > 3 && (
              <span className="ms-1 text-[12px] text-secondary">+{picked.length - 3}</span>
            )}
          </div>
          <input
            aria-label={t('Group chat name')}
            placeholder={t('Name (optional)')}
            autoFocus
            maxLength={200}
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') event.stopPropagation()
              if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault()
            }}
            className="min-w-0 flex-1 rounded-md border border-main bg-main px-3 py-2 text-[13px] text-main outline-none focus:border-line-focus"
          />
        </div>
        <TeammatePicker
          members={members}
          invitable={invitable}
          picked={picked}
          disabled={busy}
          onToggle={toggle}
        />
        <div
          aria-live="polite"
          className="space-y-1 text-[13px] leading-relaxed text-secondary empty:hidden"
        >
          {directBot ? (
            <p>
              {t('Open chat')} · <bdi>{directBot.name}</bdi>
            </p>
          ) : (
            picked.length > 0 && <p>{groupNotice}</p>
          )}
        </div>
        {picked.some((member) => member.guest) && <GuestNotice />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" data-cancel onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={busy}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {directBot ? t('Open chat') : t('Create')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
