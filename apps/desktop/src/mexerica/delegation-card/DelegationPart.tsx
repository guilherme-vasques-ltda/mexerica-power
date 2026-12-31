import clsx from 'clsx'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { t } from '../../i18n'
import { stepReason } from '../berga/labels'
import { mexeriquinhaArt } from '../mexeriquinhas'

import { partStatusOf } from './delegation'
import { PART_STATUSES, wordTone } from './partStatusView'

import type { BergaStep } from '../berga/step-types'

const ROW = 'flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-start'

/** One part: its state, what it is and who does it. It opens the Trabalho once there is one. */
export function DelegationPart({
  step,
  botName,
  onOpen,
}: {
  step: BergaStep
  botName: string | undefined
  onOpen?: (sessionId: string) => void
}) {
  const status = partStatusOf(step)
  const { Icon, tone, label } = PART_STATUSES[status]
  const { sessionId } = step
  const reason = step.usageHeld ? t('Usage limit reached') : stepReason(step, botName)
  const moving = status === 'running'
  const content = (
    <>
      <Icon
        aria-hidden
        className={clsx('size-4 shrink-0', tone, moving && 'motion-safe:animate-spin')}
      />
      <span className="flex min-w-0 flex-1 flex-col @[30rem]:flex-row @[30rem]:items-center @[30rem]:gap-3">
        <span className="min-w-0 flex-1">
          <span
            className={clsx(
              'block break-words text-[13.5px] leading-snug',
              moving || status === 'waiting' ? 'font-semibold text-main' : 'text-primary',
            )}
          >
            {step.title || t('Untitled')}
          </span>
          {reason && <span className="block break-words text-[12px] text-secondary">{reason}</span>}
        </span>
        <span className={clsx('shrink-0 text-[12.5px]', wordTone(status))}>{label()}</span>
      </span>
      <span className="flex max-w-32 shrink-0 items-center justify-end gap-2 @[30rem]:w-28">
        {botName && (
          <span className="sr-only truncate text-[12.5px] text-secondary @[30rem]:not-sr-only @[30rem]:truncate">
            {botName}
          </span>
        )}
        <AgentAvatar
          agentId={step.botId}
          avatar={mexeriquinhaArt(step.botId)}
          size={24}
          showBadge={false}
          still
        />
      </span>
    </>
  )

  return (
    <li>
      {sessionId && onOpen ? (
        <button
          type="button"
          onClick={() => onOpen(sessionId)}
          className={clsx(
            ROW,
            'cursor-pointer outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
          )}
        >
          {content}
        </button>
      ) : (
        <div className={ROW}>{content}</div>
      )}
    </li>
  )
}
