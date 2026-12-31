// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { api } from '../../../api'
import { t } from '../../../i18n'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { computerUseNeeded, needsComputerUse } from '../computerUse'
import { ComputerUseConfirm } from '../ComputerUseConfirm'

import { announceTimelineChange } from './timelineEvents'

import type { TeamMember } from '../../../types'
import type { ComputerUseRequest } from '../computerUse'

export function MentionInvites({
  chat,
  teamId,
  sessionId,
  uninvited,
  onClose,
}: {
  chat: boolean
  teamId: string
  sessionId?: string
  uninvited: TeamMember[]
  onClose: () => void
}) {
  const [computerUse, setComputerUse] = useState<ComputerUseRequest | null>(null)
  const names = uninvited.map((member) => member.name || member.email)

  return (
    <>
      <AppAlertDialog
        open={uninvited.length > 0}
        title={
          uninvited.length === 1
            ? chat
              ? t('Add {name} to this chat', { name: names[0] })
              : t('Add {name} to this task', { name: names[0] })
            : chat
              ? t('Add {n} people to this chat', { n: String(uninvited.length) })
              : t('Add {n} people to this task', { n: String(uninvited.length) })
        }
        description={
          chat
            ? t('You mentioned {names}, but they are not in this chat yet.', {
                names: names.join(', '),
              })
            : t('You mentioned {names}, but they are not in this task yet.', {
                names: names.join(', '),
              })
        }
        confirmLabel={t('Add')}
        cancelLabel={t("Don't add")}
        onConfirm={async () => {
          if (!sessionId) return
          const ids = uninvited.map((member) => member.id)
          const invite = (grantComputerUse?: boolean) =>
            api
              .agentInviteConversationParticipants(sessionId, teamId, ids, grantComputerUse)
              .then(() => announceTimelineChange(sessionId))

          await invite().catch((err: unknown) => {
            if (!needsComputerUse(err)) throw err
            setComputerUse({
              count: ids.length,
              ...computerUseNeeded(err),
              confirm: () => invite(true),
            })
          })
        }}
        onClose={onClose}
      />
      <ComputerUseConfirm request={computerUse} onClose={() => setComputerUse(null)} />
    </>
  )
}
