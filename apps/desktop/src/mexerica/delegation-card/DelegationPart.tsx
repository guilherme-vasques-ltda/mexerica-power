import { t } from '../../i18n'
import { stepReason } from '../berga/labels'
import { mexeriquinhaArt } from '../mexeriquinhas'

import { partStatusOf } from './delegation'
import { PartLine } from './PartLine'
import { PART_STATUSES } from './partStatusView'

import type { BergaStep } from '../berga/step-types'
import type { RequestStops } from '../berga/useRequestStops'

/** One part: its state, what it is and who does it. It opens the Trabalho once there is one. */
export function DelegationPart({
  step,
  botName,
  onOpen,
  stops,
}: {
  step: BergaStep
  botName: string | undefined
  onOpen?: (sessionId: string) => void
  stops?: RequestStops
}) {
  const status = partStatusOf(step)
  const { sessionId } = step

  return (
    <PartLine
      status={status}
      title={step.title || t('Untitled')}
      reason={step.usageHeld ? t('Usage limit reached') : stepReason(step, botName)}
      sessionId={sessionId}
      standing={PART_STATUSES[status].label()}
      who={{ id: step.botId, name: botName, avatar: mexeriquinhaArt(step.botId) }}
      onOpen={sessionId && onOpen ? () => onOpen(sessionId) : undefined}
      action={stops?.button(step)}
      below={stops?.below(step)}
    />
  )
}
