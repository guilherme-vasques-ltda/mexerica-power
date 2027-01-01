import { t } from '../../i18n'
import { stepReason } from '../berga/labels'
import { StepWait } from '../berga/StepWait'
import { mexeriquinhaArt } from '../mexeriquinhas'

import { partStatusOf } from './delegation'
import { PartLine } from './PartLine'
import { PART_STATUSES } from './partStatusView'

import type { BergaStep } from '../berga/step-types'
import type { RequestStops } from '../berga/useRequestStops'

/** One part: its state, what it is and who does it. It opens the Trabalho once there is one. */
export function DelegationPart({
  step,
  steps,
  botName,
  onOpen,
  stops,
}: {
  step: BergaStep
  steps: BergaStep[]
  botName: string | undefined
  onOpen?: (sessionId: string) => void
  stops?: RequestStops
}) {
  const status = partStatusOf(step)
  const { sessionId } = step

  return (
    <PartLine
      stepIndex={step.index}
      status={status}
      title={step.title || t('Untitled')}
      reason={step.usageHeld ? t('Usage limit reached') : stepReason(step, botName)}
      sessionId={sessionId}
      standing={PART_STATUSES[status].label()}
      who={{ id: step.botId, name: botName, avatar: mexeriquinhaArt(step.botId) }}
      onOpen={sessionId && onOpen ? () => onOpen(sessionId) : undefined}
      action={stops?.button(step)}
      below={
        <>
          {!stepReason(step, botName) && <StepWait step={step} steps={steps} />}
          {step.recoveryAttempted && (
            <p className="px-2 text-[12px] text-secondary">
              {step.recoveryResponded
                ? t('Agent responded to the automatic recovery.')
                : t('Automatic recovery started. Work resumption is unconfirmed.')}
            </p>
          )}
          {stops?.below(step)}
        </>
      }
    />
  )
}
