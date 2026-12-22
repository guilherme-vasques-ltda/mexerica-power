import { TriangleAlert } from 'lucide-react'

import { getToolLabel } from '../../components/agent/panel/toolPartUtils'
import { t } from '../../i18n'

import { QuietDetails } from './QuietDetails'
import { outsideSignalReason } from './signals'

import type { ToolPart } from '../../components/agent/panel/parts'

/** One line per reply: something the Bot read may carry an order. It never blocks anything. */
export function OutsideSignalsNotice({ parts }: { parts: ToolPart[] }) {
  return (
    <div data-outside-signals="" className="text-[12.5px] leading-5 text-secondary">
      <p role="status" className="flex items-start gap-1.5">
        <TriangleAlert
          aria-hidden
          className="mt-[3px] size-3.5 shrink-0 text-status-warning"
          strokeWidth={2}
        />
        <span className="min-w-0">{t('Something the Bot read may carry a hidden order.')}</span>
      </p>
      <QuietDetails label={t('View details')}>
        <ul className="mb-1 mt-1 space-y-1.5">
          {parts.map((part) => (
            <li key={part.toolCallId}>
              <span className="text-main [overflow-wrap:anywhere]">{getToolLabel(part)}</span>
              <ul className="ms-4 list-disc">
                {part.outsideSignals?.map((signal) => (
                  <li key={signal}>{outsideSignalReason(signal)}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <p>
          {t('The Bot has already read this text. Check before you approve anything based on it.')}
        </p>
      </QuietDetails>
    </div>
  )
}
