// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { LeaveChatConfirm } from '../../mexerica/groups/LeaveChatConfirm'

import { useArchiveBotConfirm } from './archive-bot-confirm'
import { useGroupPhotoChange } from './group-photo-change'
import { useLeaveTaskConfirm } from './leave-task-confirm'

function useLeaveChatConfirm(teamId: string) {
  const viewerId = useCurrentUser()?.id ?? ''
  const [target, setTarget] = useState<{ team: string; user: string; chat: string }>()
  const show = target && target.team === teamId && target.user === viewerId

  return {
    confirm: (chat: string) => setTarget({ team: teamId, user: viewerId, chat }),
    dialog: show ? (
      <LeaveChatConfirm
        teamId={teamId}
        viewerId={viewerId}
        chat={target.chat}
        close={() => setTarget(undefined)}
      />
    ) : null,
  }
}

/** The questions a row's menu asks before acting, the pickers it opens, and their dialogs. */
export function useRowConfirms(teamId: string, archiveChat: (sessionId: string) => Promise<void>) {
  const archiveBot = useArchiveBotConfirm(archiveChat)
  const leaveChat = useLeaveChatConfirm(teamId)
  const leaveTask = useLeaveTaskConfirm(teamId)
  const groupPhoto = useGroupPhotoChange(teamId)

  return {
    menuProps: {
      confirmArchiveBot: archiveBot.confirm,
      confirmLeaveChat: leaveChat.confirm,
      confirmLeaveTask: leaveTask.confirm,
      changeGroupPhoto: groupPhoto.change,
    },
    dialogs: (
      <>
        {archiveBot.dialog}
        {leaveTask.dialog}
        {leaveChat.dialog}
        {groupPhoto.dialog}
      </>
    ),
  }
}
