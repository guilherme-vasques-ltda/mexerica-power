import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { requestSettingsSection } from '../settings-link/openSettings'

import { QuickQuestionForm } from './QuickQuestionForm'
import { useQuickQuestionOffer } from './useQuickQuestionOffer.ts'

type Props = { teamId: string; userId: string; pane?: string; onClose: () => void }

export function QuickQuestionDialog({ teamId, userId, pane, onClose }: Props) {
  const offer = useQuickQuestionOffer(teamId, userId, 'always')
  const data = offer.data
  const openSettings = (section: string) => {
    onClose()
    requestSettingsSection(section)
  }

  return (
    <Modal open title={t('Quick question')} width={640} onClose={onClose}>
      <div className="titlebar-no-drag flex flex-col gap-3 px-5 pb-5 text-[13px]">
        {!data ? (
          offer.isPending ? (
            <p role="status" className="text-secondary">
              {t('Loading…')}
            </p>
          ) : (
            <div role="status" className="flex flex-col items-start gap-2 text-secondary">
              <p>{t('Could not load quick questions.')}</p>
              <Button variant="secondary" size="sm" onClick={() => void offer.refetch()}>
                {t('Try again')}
              </Button>
            </div>
          )
        ) : data.ai !== 'ready' || data.connections.length === 0 ? (
          <div role="status" className="flex flex-col items-start gap-2 text-secondary">
            <p>
              {data.ai === 'unsupported'
                ? t("Your connected AI can't answer quick questions yet.")
                : t('Connect your own AI to ask quick questions.')}
            </p>
            <Button size="sm" onClick={() => openSettings('workspace.computers')}>
              {t('Connect your AI')}
            </Button>
          </div>
        ) : (
          <QuickQuestionForm
            teamId={teamId}
            userId={userId}
            offer={data}
            pane={pane}
            onOpenSettings={openSettings}
            onClose={onClose}
          />
        )}
      </div>
    </Modal>
  )
}
