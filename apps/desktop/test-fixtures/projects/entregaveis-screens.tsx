// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Where a shortcut to a deliverable shows in the Entregáveis preview: the Drive and a conversation.
import { DriveView } from '../../src/mexerica/drive/DriveView'
import { CorrectionsPage } from '../../src/mexerica/projects-area/deliverables/CorrectionsPage'
import { DeliverableCard } from '../../src/mexerica/projects-area/deliverables/DeliverableCard'
import { readDeliverableCard } from '../../src/mexerica/projects-area/deliverables/deliverableToolResult'

import { PLAN_ID, PROJECT_ID, TEAM } from './entregaveis-data'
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

export const CorrectionsScreen = () => (
  <CorrectionsPage teamId={TEAM} projectId={PROJECT_ID} deliverableId={PLAN_ID} />
)

export function CardScreen() {
  const card = readDeliverableCard(CARD_PART)

  return <div className="p-6">{card && <DeliverableCard teamId={TEAM} {...card} />}</div>
}
