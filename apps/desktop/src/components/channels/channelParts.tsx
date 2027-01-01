// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useContext } from 'react'

import { t } from '../../i18n'
import { showBotAccess } from '../../lib/botDetailsPanel'
import { ChannelMark } from '../../mexerica/channels/ChannelMark'
import { AgentAvatar } from '../agent/AgentAvatar'
import { Avatar } from '../Avatar'
import { Button } from '../ui/button'

import { ChatIconSize } from './chatIconSize'
import { groupPhotoSrc } from './groupPhotoSrc'

import type { ChannelFace } from '../../api'

/**
 * Where a group chat's member faces sit, as the design system draws them in a
 * 36px box: whoever spoke last largest, top left. Each is [left, top, size].
 */
const CHAT_CLUSTER = [
  [0, 0, 24],
  [18, 12, 18],
  [5, 22, 14],
] as const

/**
 * A chat's icon: the one other member's face, or up to three members clustered
 * as in the design system. A chat with nobody else shows its title's initials.
 */
export function ChatIcon({
  faces,
  groupPhoto,
  title,
  size: given = 22,
  sidebar: inSidebar = false,
  looping = false,
  className,
}: {
  faces?: ChannelFace[]
  groupPhoto?: string
  title: string
  size?: number
  /** The size a face takes in the sidebar. */
  sidebar?: boolean
  /** The face plays its idle loop, as for a running turn (a Bot whose sub-agent works). */
  looping?: boolean
  className?: string
}) {
  const override = useContext(ChatIconSize)
  // The pin shelf draws faces larger than a sidebar row's 36px, so its explicit size turns that off.
  const sidebar = inSidebar && override === undefined
  const size = override ?? (sidebar ? 36 : given)
  const members = (faces ?? []).slice(0, CHAT_CLUSTER.length)

  const photo = groupPhotoSrc(groupPhoto)

  if (photo)
    return (
      <Avatar src={photo} name={title} size={size} className={clsx('rounded-full', className)} />
    )
  if (!members[0])
    return <Avatar name={title} size={size} className={clsx('rounded-full', className)} />
  if (members.length === 1)
    return (
      <span aria-hidden="true" className={clsx('inline-flex shrink-0', className)}>
        <Face face={members[0]} size={size} sidebar={sidebar} looping={looping} />
      </span>
    )
  const scale = size / 36

  return (
    <span
      aria-hidden="true"
      className={clsx('relative inline-flex shrink-0', className)}
      style={{ width: size, height: size }}
    >
      {members.map((face, index) => {
        const [left, top, disc] = CHAT_CLUSTER[index].map((value) => value * scale)
        const mask = ringCuts(members.length, index, scale)

        return (
          <span
            key={face.id}
            data-chat-face={face.id}
            className="absolute flex items-center justify-center overflow-hidden rounded-full bg-surface-sunken"
            style={{
              left,
              top,
              width: disc,
              height: disc,
              ...(mask && { maskImage: mask, maskComposite: 'intersect' }),
            }}
          >
            <Face face={face} size={disc} showBadge={false} looping={index === 0 && looping} />
          </span>
        )
      })}
    </span>
  )
}

/**
 * The faces drawn over face `index`, cut out of it with a 2px margin, so each
 * face's ring is whatever lies behind the icon: a row's hover or selection too.
 */
function ringCuts(count: number, index: number, scale: number) {
  const [left, top] = CHAT_CLUSTER[index]
  const cuts = CHAT_CLUSTER.slice(index + 1, count).map(([x, y, size]) => {
    const at = `${String((x + size / 2 - left) * scale)}px ${String((y + size / 2 - top) * scale)}px`
    const radius = (size / 2 + 2) * scale

    return `radial-gradient(circle at ${at}, transparent ${String(radius)}px, #000 ${String(radius + 0.5)}px)`
  })

  return cuts.length ? cuts.join(', ') : undefined
}

/** A chat's face in its header; until the chat loads, a quiet circle holds its place, not a "?". */
export function ChatHeaderIcon({
  faces,
  groupPhoto,
  title,
  loading,
  mark,
}: {
  /** A channel's # in place of its members' faces. */
  mark?: boolean
  faces?: ChannelFace[]
  groupPhoto?: string
  title: string
  loading: boolean
}) {
  if (loading)
    return <span aria-hidden="true" className="size-7 shrink-0 rounded-full bg-state-hover" />

  if (mark)
    return (
      <span className="flex size-7 shrink-0 items-center justify-center text-secondary">
        <ChannelMark size={24} />
      </span>
    )

  return <ChatIcon faces={faces} groupPhoto={groupPhoto} title={title} size={28} />
}

// Bots keep their runtime badge wherever their face appears.
function Face({
  face,
  size,
  sidebar,
  showBadge,
  looping,
}: {
  face: ChannelFace
  size: number
  sidebar?: boolean
  /** False inside a group chat's cluster, whose faces carry no badge. */
  showBadge?: boolean
  looping?: boolean
}) {
  return face.agent ? (
    <AgentAvatar
      agentId={face.id}
      avatar={face.agent.avatar}
      avatarBackground={face.agent.avatarBackground}
      provider={face.agent.provider}
      size={size}
      sidebar={sidebar}
      showBadge={showBadge}
      looping={looping}
    />
  ) : (
    <Avatar src={face.avatarURL} name={face.name} size={size} className="rounded-full" />
  )
}

/**
 * The last line in the chat of a Bot that has never been given a selection. It
 * says only that the Bot has no computer: with nothing saved, it still reaches
 * the kinds that are team-wide when unset. Choose opens Bot details' Access
 * section. Gone once anything is saved.
 */
export function ChooseAccessBanner({ bot }: { bot: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl bg-state-hover py-1 pl-3 pr-1 text-xs leading-4">
      <div className="min-w-0 flex-1 text-secondary">
        {t("This Bot can't use any computers yet. Choose what it may use.")}
      </div>
      <Button size="sm" variant="secondary" onClick={() => showBotAccess(bot)}>
        {t('Choose')}
      </Button>
    </div>
  )
}
