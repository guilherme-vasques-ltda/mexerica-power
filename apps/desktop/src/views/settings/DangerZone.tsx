// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { api } from '../../api'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { showReaderBlock } from '../../mexerica/vault-readers'

import type { AtlasTeam } from '../../types'

// Owners disband the workspace; everyone else leaves it.
export function DangerZone({
  team,
  onTeamRemoved,
}: {
  team: AtlasTeam
  onTeamRemoved: (teamId: string) => void
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)

  const canDelete = Boolean(team.isOwner)

  const teamName = team.name || t('this team')

  // Failures surface through the global toast (never inline under the button),
  // so we catch here rather than letting the dialog render the error itself.
  async function confirmAction() {
    try {
      if (canDelete) {
        await api.atlasDeleteTeam(team.id)
        toast.success(t('Team deleted'))
      } else {
        await api.atlasLeaveTeam(team.id)
        toast.success(t('Left team'))
      }
      onTeamRemoved(team.id)
    } catch (err) {
      setConfirmOpen(false)
      if (canDelete && showReaderBlock(err, () => setConfirmOpen(true))) return
      toast.apiError(canDelete ? t('Could not delete team') : t('Could not leave team'), err)
    }
  }

  return (
    <div className="mt-8 rounded-lg border border-error/25 bg-error/[0.04] p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-main">
            {canDelete ? t('Delete team') : t('Leave team')}
          </div>
          <div className="mt-0.5 text-[12.5px] leading-relaxed text-tertiary">
            {canDelete
              ? t(
                  'Deletes this team for every member. Computers added from Mexerica in this team are permanently deleted, with their files. Its WhatsApp history and Mexerica Plugins sign-ins start being removed right away. After 30 days, part of its data is deleted, such as Boards and team memories. Conversations, messages and the keys of some connected services stay stored: deleting them automatically is not ready yet.',
                )
              : t("You'll lose access until someone invites you back.")}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          className="h-9 flex-shrink-0 rounded-md border border-error/40 px-3 text-[13px] font-medium text-error transition-colors hover:bg-error/10"
        >
          {canDelete ? t('Delete') : t('Leave')}
        </button>
      </div>

      <AppAlertDialog
        open={confirmOpen}
        destructive
        title={canDelete ? t('Delete team') : t('Leave team')}
        description={
          canDelete
            ? t(
                "Delete {name}? The team is removed for every member and they lose access to it. Computers added from Mexerica in this team are permanently deleted, with their files. Its WhatsApp history and Mexerica Plugins sign-ins start being removed right away. After 30 days, part of its data is deleted, such as Boards and team memories. Conversations, messages and the keys of some connected services stay stored: deleting them automatically is not ready yet. This can't be undone. If you want a copy, export the team before you delete it.",
                { name: teamName },
              )
            : t(
                "Leave {name}? You'll lose access to this team until someone invites you back. Computers you share here stop being shared, so teammates' chats on them stop working, and the computers you added from Nuphos here go to the team owner.",
                { name: teamName },
              )
        }
        confirmLabel={canDelete ? t('Delete team') : t('Leave team')}
        onConfirm={confirmAction}
        onClose={() => setConfirmOpen(false)}
      />
    </div>
  )
}
