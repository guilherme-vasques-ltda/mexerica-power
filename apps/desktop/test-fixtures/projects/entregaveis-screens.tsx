// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Where a shortcut to a deliverable shows in the Entregáveis preview: the Drive and a conversation.
import { DriveView } from '../../src/mexerica/drive/DriveView'
import { DeliverableCard } from '../../src/mexerica/projects-area/deliverables/DeliverableCard'
import { readDeliverableCard } from '../../src/mexerica/projects-area/deliverables/deliverableToolResult'

import { TEAM } from './entregaveis-data'
import { CARD_PART } from './entregaveis-drive'

export const DriveScreen = () => (
  <DriveView
    teamId={TEAM}
    userId="demo"
    page="team.drive"
    documentId=""
    rail
    onNavigate={() => undefined}
    onOpenConversation={() => undefined}
  />
)

export function CardScreen() {
  const card = readDeliverableCard(CARD_PART)

  return <div className="p-6">{card && <DeliverableCard teamId={TEAM} {...card} />}</div>
}
