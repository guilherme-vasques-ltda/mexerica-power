import { useState } from 'react'

import { engineInstanceId } from '../../../shared/mexerica/engine-instance'
import { focusAtEndSoon } from '../../components/agent/panel/composerSerialize'
import { Modal } from '../../components/Modal'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { AutoCompactionSection } from './AutoCompactionSection'
import { BackgroundSummaryControls } from './BackgroundSummaryControls'

import type { SlashCommand } from '../../components/agent/panel/composerSlashCommands'
import type { RefObject } from 'react'

export function useAutoCompactionSlash(
  scope: {
    teamId?: string
    sessionId?: string
    runtimeId?: string
    model?: string
    modelLimit?: number
    readOnly?: boolean
  },
  editor: RefObject<HTMLDivElement | null>,
) {
  const { teamId, sessionId, runtimeId, model, modelLimit, readOnly } = scope
  const userId = useCurrentUser()?.id
  const eligible = Boolean(teamId && sessionId && userId && !readOnly)
  const page = eligible ? JSON.stringify([teamId, sessionId, userId]) : null
  const [previous, setPrevious] = useState(page)
  const [open, setOpen] = useState(false)

  if (page !== previous) {
    setPrevious(page)
    setOpen(false)
  }
  const instanceId = engineInstanceId(runtimeId)
  const target =
    instanceId && teamId && sessionId && model
      ? { instanceId, teamId, chatId: sessionId, model }
      : null
  const command: SlashCommand | undefined = eligible
    ? {
        id: 'auto-compact',
        title: t('Automatic conversation summaries'),
        description: t('Automatic conversation summaries'),
        run: () => setOpen(true),
      }
    : undefined
  const dialog = page && open && previous === page && teamId && userId && (
    <Modal
      open
      title={t('Automatic conversation summaries')}
      width={520}
      focusFirstControl={false}
      onClose={() => {
        setOpen(false)
        focusAtEndSoon(editor)
      }}
    >
      <div className="space-y-4 px-4 pb-4 pt-3">
        <AutoCompactionSection
          teamId={teamId}
          userId={userId}
          inConversation
          model={model}
          modelLimit={modelLimit}
        />
        <BackgroundSummaryControls key={JSON.stringify(target)} target={target} userId={userId} />
      </div>
    </Modal>
  )

  return { command, dialog }
}
