import { Modal } from '../../components/Modal'
import { t } from '../../i18n'

import { AgendasPanel } from './AgendasPanel'

import type { AgendasCardState } from './use-agendas-card'

export function AgendasDialog({ card }: { card: AgendasCardState }) {
  if (!card.open || !card.state) return null

  return (
    <Modal open title={t('Calendars')} width={640} onClose={() => card.setOpen(false)}>
      <div className="px-4 py-3">
        <AgendasPanel teamId={card.teamId} state={card.state} />
      </div>
    </Modal>
  )
}
