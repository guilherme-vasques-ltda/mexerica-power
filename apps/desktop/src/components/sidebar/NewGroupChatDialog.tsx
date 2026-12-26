// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Loader2, Users } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { externalMention, useExternalBots } from '../../mexerica/bot-bridge/useExternalBots'
import { useInviteRoster } from '../../mexerica/groups/useInviteRoster'
import { GuestNotice } from '../../mexerica/guest-bot/GuestNotice'
import { addableAgents, teammateBots } from '../agent/channelPeople'
import { PersonFace } from '../agent/PersonFace'
import type { Pickable } from '../agent/PersonFace'
import { TeammatePicker } from '../agent/TeammatePicker'
import { useTeamDirectory } from '../agent/useTeamDirectory'
import { inviteGroup, missingInvites } from '../../mexerica/groups/groupInvites'
import { markChannel } from '../channels/channelKind'
import { Modal } from '../Modal'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

/**
 * "New Group Chat": a name and who is in it, and nothing exists until Create.
 * An empty name leaves the chat called by its members, as the backend names it.
 * The intent stays a group even when it starts with one Bot and no title.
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
  const { members, retryMembers } = useInviteRoster(teamId)
  const [picked, setPicked] = useState<Pickable[]>([])
  const [busy, setBusy] = useState(false)
  const externalBots = useExternalBots(teamId)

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
  const [created, setCreated] = useState<string>()
  const [missing, setMissing] = useState<Pickable[]>()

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
    const bots = picked.filter((m) => m.agent)

    if (bots.some((m) => m.externalLinkId) && bots.length !== picked.length) {
      toast.error(t('External Bots are only available in your private groups for now.'))

      return
    }
    const reserved =
      directory?.flatMap((m) => m.bots.filter((b) => b.reserved).map((b) => b.sessionId)) ?? []

    if (!created && bots.length > 1 && bots.some((b) => b.reserved || reserved.includes(b.id))) {
      toast.error(t('A reserved Bot cannot share a chat with other Bots.'))

      return
    }
    setBusy(true)
    let chat = created

    try {
      if (!chat) {
        chat = (await api.agentCreateChannel(teamId, true, name.trim())).sessionId
        markChannel(chat)
        setCreated(chat)
      }
      const pending = created ? await missingInvites(teamId, chat, picked) : picked

      if (pending.length) {
        await inviteGroup(teamId, chat, pending)
        if (pending.some((m) => m.externalLinkId)) await externalBots.refresh()
        const absent = await missingInvites(teamId, chat, picked)

        if (absent.length) {
          setMissing(absent)

          return
        }
      }
      onCreated(chat)
    } catch (err) {
      setMissing(undefined)
      toast.apiError(
        chat ? t('Failed to load participants') : t('Could not create the group chat'),
        err,
        {
          fallback: t('Check your connection and try again.'),
        },
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      title={t('New Group Chat')}
      appearance="prompt"
      width={440}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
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
            disabled={busy || !!created}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') event.stopPropagation()
              if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault()
            }}
            className="min-w-0 flex-1 rounded-md border border-main bg-main px-3 py-2 text-[13px] text-main outline-none focus:border-line-focus"
          />
        </div>
        {created ? (
          <p
            role="status"
            className="max-h-44 overflow-auto break-words text-[13px] text-secondary"
          >
            {busy
              ? t('Adding…')
              : missing
                ? t('{joined} of {total} joined. Still missing: {names}', {
                    joined: String(picked.length - missing.length),
                    total: String(picked.length),
                    names: missing.map((item) => item.name || item.email).join(', '),
                  })
                : t('Failed to load participants')}
          </p>
        ) : (
          <TeammatePicker
            members={members}
            retryMembers={retryMembers}
            invitable={invitable}
            picked={picked}
            disabled={busy}
            onToggle={toggle}
          />
        )}
        {!created && picked.length > 0 && (
          <p aria-live="polite" className="text-[13px] leading-relaxed text-secondary">
            {groupNotice}
          </p>
        )}
        {picked.some((member) => member.guest) && <GuestNotice />}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-cancel
            disabled={busy}
            onClick={() => (created ? onCreated(created) : onClose())}
          >
            {created ? t('Open chat') : t('Cancel')}
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={busy}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {created ? t('Retry') : t('Create')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
