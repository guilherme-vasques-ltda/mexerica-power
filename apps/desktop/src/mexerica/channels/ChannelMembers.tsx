import { ChevronDown, Link2, Plus, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { memberPresenceNote, presenceLook } from '../../components/agent/presenceReason'
import { useSessionParticipants } from '../../components/agent/SessionParticipants'
import { agentSessionUrl } from '../../components/agent/sessionUrl'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { copyLinkWithFeedback } from '../../lib/copyLink'
import { runtimeTurnActive } from '../../lib/runtimeExecution'
import { GroupBotPauseReview } from '../group-bot-pause/GroupBotPause'
import { LeaveChatConfirm } from '../groups/LeaveChatConfirm'
import { personName } from '../removed-person/removedPerson'

import { AddToChannel } from './AddToChannel'
import { ChannelAccessRow } from './ChannelAccessRow'
import { AgentMenu, PersonMenu } from './MemberMenus'
import { MemberRow } from './MemberRow'

import type { ChannelAgent } from '../../api'
import type { ParticipantsProps } from '../../components/agent/SessionParticipants'
import type { ReactNode } from 'react'

/** The second line of an Agent's row: what keeps it from answering first, then what it does. */
function agentLine(agent: ChannelAgent) {
  if (agent.inactiveGuest) return `${t('Inactive')} · ${t('Private')}`
  if (agent.groupPause?.paused) return t('Paused in this channel')
  if (runtimeTurnActive(agent.runtimeState)) return t('Answering now')
  if (agent.presence && agent.presence.state !== 'online') {
    const { color, label } = presenceLook(agent.presence)

    return (
      <span className="flex items-center gap-1.5">
        <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${color}`} />
        {label}
      </span>
    )
  }

  return agent.role
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  const id = useId()

  return (
    <section aria-label={title}>
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex h-8 w-full items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-tertiary outline-none hover:bg-state-hover hover:text-secondary focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
        >
          <ChevronDown
            aria-hidden
            className={`size-3.5 transition-transform motion-reduce:transition-none ${open ? '' : '-rotate-90 rtl:rotate-90'}`}
          />
          {title}
          <span className="tabular-nums">{count}</span>
        </button>
      </h3>
      <div id={id} hidden={!open}>
        {children}
      </div>
    </section>
  )
}

export function ChannelMembers({
  title,
  adding,
  onAdding,
  onMention,
  onOpenBot,
  onOpenSession,
  onClose,
  ...share
}: Omit<ParticipantsProps, 'channel'> & {
  channel: NonNullable<ParticipantsProps['channel']>
  title: string
  /** Whether "Add to channel" is open. */
  adding: boolean
  onAdding: (adding: boolean) => void
  /** Writes a mention in the message box; absent where the viewer cannot write. */
  onMention?: (name: string, id: string) => void
  onOpenBot: (bot: string) => void
  onOpenSession: (sessionId: string) => void
  onClose: () => void
}) {
  const here = useSessionParticipants(share)
  const { sessionId, teamId, currentUserId, canManage, channel } = share
  const [leaving, setLeaving] = useState(false)
  const [review, setReview] = useState<ChannelAgent>()
  const url = agentSessionUrl(teamId, sessionId)
  // The menu gives the focus back to its row as it closes; the mention then takes it to the box.
  const called = useRef<() => void>(undefined)
  const call =
    onMention &&
    ((name: string, id: string) => {
      called.current = () => onMention(name, id)
    })
  const onClosed = () => {
    called.current?.()
    called.current = undefined
  }

  const header = (
    <header className="flex h-10 shrink-0 items-center gap-0.5 ps-2">
      <h2 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-main">
        {t('In this channel')}
      </h2>
      <IconButton
        label={t('Copy link')}
        icon={<Link2 aria-hidden />}
        onClick={() =>
          void copyLinkWithFeedback(url, (text) => navigator.clipboard.writeText(text), {
            onSuccess: () => toast.success(t('Link copied')),
            onError: () => toast.error(t('Could not copy the link')),
          })
        }
      />
      <IconButton label={t('Close')} icon={<X aria-hidden />} onClick={onClose} />
    </header>
  )

  if (!here) return header
  const { participants, agents, pending, everyone, remove } = here
  const isIn = participants.some((person) => person.id === currentUserId)
  const people = [...participants].sort(
    (a, b) => Number(b.id === currentUserId) - Number(a.id === currentUserId),
  )
  const note = memberPresenceNote(agents, currentUserId, participants)
  const shown = (id: string) => everyone.find((each) => each.id === id && each.agent)

  return (
    <>
      {header}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto scrollbar-thin">
        <Group title={t('Bots')} count={agents.length}>
          {agents.map((agent) => {
            const face = shown(agent.sessionId)

            return (
              face && (
                <MemberRow
                  key={agent.sessionId}
                  person={face}
                  name={agent.title}
                  detail={agentLine(agent)}
                  dim={agent.groupPause?.paused || agent.inactiveGuest}
                  onClosed={onClosed}
                  menu={
                    <AgentMenu
                      {...{ agent, teamId, onOpenBot, onOpenSession, canManage }}
                      onMention={call}
                      channelId={sessionId}
                      note={note({ id: agent.sessionId })}
                      own={agent.ownerId === currentUserId}
                      onChanged={channel.onAgentsChange}
                      onReview={() => setReview(agent)}
                      onRemove={
                        face.agent?.removable && pending === null ? () => remove(face) : undefined
                      }
                    />
                  }
                />
              )
            )
          })}
          {agents.length === 0 && (
            <p className="px-2 py-1 text-[13px] text-secondary">{t('No Agents yet.')}</p>
          )}
        </Group>
        <Group title={t('People')} count={people.length}>
          {people.map((person) => {
            const self = person.id === currentUserId
            const menu = {
              onMention:
                call && !self && !person.deactivated
                  ? () => call(person.name || person.email, person.id)
                  : undefined,
              onLeave: self ? () => setLeaving(true) : undefined,
              onRemove:
                canManage && !self && !person.isOwner && pending === null
                  ? () => remove(person)
                  : undefined,
            }

            return (
              <MemberRow
                key={person.id}
                person={person}
                name={self ? `${personName(person)} ${t('(you)')}` : personName(person)}
                detail={person.isOwner ? t('Looks after the channel') : undefined}
                dim={person.deactivated}
                onClosed={onClosed}
                menu={Object.values(menu).some(Boolean) ? <PersonMenu {...menu} /> : undefined}
              />
            )
          })}
        </Group>
        {here.canPick && (isIn || canManage) && (
          <button
            type="button"
            onClick={() => onAdding(true)}
            className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-[13px] font-medium text-main outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
          >
            <span className="flex size-8 shrink-0 items-center justify-center text-secondary">
              <Plus aria-hidden className="size-4" />
            </span>
            {t('Add to channel')}
          </button>
        )}
      </div>
      <ChannelAccessRow
        value={here.generalAccess}
        canManage={canManage}
        busy={pending !== null}
        onChange={here.changeGeneralAccess}
      />
      {adding && <AddToChannel {...here} title={title} onClose={() => onAdding(false)} />}
      {here.sharingDialog}
      {leaving && (
        <LeaveChatConfirm
          teamId={teamId}
          chat={sessionId}
          viewerId={currentUserId}
          close={() => setLeaving(false)}
        />
      )}
      {review && (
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
