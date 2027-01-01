// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { externalMention, useExternalBots } from '../../mexerica/bot-bridge/useExternalBots'
import { useInviteRoster } from '../../mexerica/groups/useInviteRoster'
import { ChannelAccessField, ChannelNameField } from '../../mexerica/channels/ChannelFields'
import { MemberPicker } from '../../mexerica/channels/MemberPicker'
import { PickedNotice } from '../../mexerica/channels/PickedNotice'
import { useOpenChannels } from '../../mexerica/channels/useOpenChannels'
import { addableAgents, teammateBots } from '../agent/channelPeople'
import type { GeneralAccess } from '../../api/agent-types'
import type { Pickable } from '../agent/PersonFace'
import { useTeamDirectory } from '../agent/useTeamDirectory'
import { inviteGroup, missingInvites } from '../../mexerica/groups/groupInvites'
import { markChannel } from '../channels/channelKind'
import { Modal } from '../Modal'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

/** "New channel": its name, who in the team sees it and who is in it; nothing exists until Create. */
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
  const [unnamed, setUnnamed] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  // An older server only makes channels for the people added.
  const { available: openable } = useOpenChannels(teamId)
  const [access, setAccess] = useState<GeneralAccess>('none')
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
    // A name typed with its # is the name after it.
    const title = name.replace(/^[#\s]+/u, '').trim()

    if (!title) {
      setUnnamed(true)
      nameRef.current?.focus()

      return
    }
    setBusy(true)
    let chat = created

    try {
      if (!chat) {
        const made = openable
          ? window.api.mexericaCreateChannel(teamId, title, access)
          : api.agentCreateChannel(teamId, true, title)

        chat = (await made).sessionId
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
      width={480}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <form
        className="titlebar-no-drag flex flex-col gap-4 px-5 pt-1 pb-5"
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy) void create()
        }}
      >
        <ChannelNameField
          ref={nameRef}
          value={name}
          error={unnamed ? t('Give the channel a name.') : undefined}
          disabled={busy || !!created}
          onChange={(next) => {
            setName(next)
            setUnnamed(false)
          }}
        />
        {openable && !created && (
          <ChannelAccessField value={access} disabled={busy} onChange={setAccess} />
        )}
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
          <MemberPicker
            teamId={teamId}
            label={{ text: t('Who takes part') }}
            members={members}
            retryMembers={retryMembers}
            invitable={invitable}
            picked={picked}
            disabled={busy}
            onToggle={toggle}
          />
        )}
        {!created && <PickedNotice picked={picked} />}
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
            {created ? t('Retry') : t('Create channel')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
