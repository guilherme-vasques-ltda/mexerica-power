// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { ConnectAiStep } from '../../../mexerica/first-use/ConnectAiStep'
import { AddAgentDialog } from '../../settings/AddAgentDialog'

import { OPEN_COMPUTERS, agentSetup, openAgentSetup } from './agentSetupStore'

import type { AgentSetupRequest } from './agentSetupStore'

export function AgentSetupContent({ request }: { request: AgentSetupRequest }) {
  if (request.kind === 'runtime') {
    return (
      <AddAgentDialog
        teamId={request.teamId}
        onClose={agentSetup.close}
        {...(request.box && {
          onBoxCreated: () => window.dispatchEvent(new Event(OPEN_COMPUTERS)),
          // Back to where the cloud computer was chosen, not a first step never seen.
          onBack: () => openAgentSetup(request.teamId),
        })}
      />
    )
  }

  return (
    <Modal open title={t('Connect your AI')} width={600} onClose={agentSetup.close}>
      <div className="space-y-5 p-5">
        <ConnectAiStep teamId={request.teamId} onReady={agentSetup.close} />
        <div className="flex justify-end">
          <Button variant="secondary" onClick={agentSetup.close}>
            {t('Done')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
