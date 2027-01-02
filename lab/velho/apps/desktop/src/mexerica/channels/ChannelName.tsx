import { EditableConversationTitle } from '../../components/agent/panel/ConversationTitleEditor'
import { canChangeGroupPhoto } from '../../components/channels/canChangeGroupPhoto'
import { ChatHeaderIcon } from '../../components/channels/channelParts'
import { GroupPhotoButton } from '../../components/channels/GroupPhotoButton'

import { wearsChannelMark } from './channel'

import type { AgentConversation, ChannelFace } from '../../api'
import type { ReactNode } from 'react'

export type NamedChat = {
  sessionId: string
  isOwner?: boolean
  faces?: ChannelFace[]
  group?: true
  groupPhoto?: string
  external?: AgentConversation['external']
  externalBotDirect?: true
}

/** A channel's # or photo and its name, which its owner changes here. */
export function ChannelName({
  teamId,
  chat,
  title,
  detail,
}: {
  teamId: string
  /** Undefined while the chat loads. */
  chat: NamedChat | undefined
  title: string
  /** A quiet line under the name. */
  detail?: ReactNode
}) {
  const mark = wearsChannelMark(chat)

  return (
    <>
      {chat && canChangeGroupPhoto(chat) ? (
        <GroupPhotoButton
          key={chat.sessionId}
          teamId={teamId}
          chat={chat}
          title={title}
          mark={mark}
        />
      ) : (
        <ChatHeaderIcon
          faces={chat?.faces}
          groupPhoto={chat?.groupPhoto}
          title={title}
          loading={!chat}
          mark={mark}
        />
      )}
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 text-[15px] font-semibold leading-5 text-main [&_button]:text-start [&_button_svg]:opacity-100">
          <EditableConversationTitle
            sessionId={chat?.sessionId ?? null}
            teamId={teamId}
            title={title}
            canRename={chat?.isOwner === true}
          />
        </span>
        {detail}
      </span>
    </>
  )
}
