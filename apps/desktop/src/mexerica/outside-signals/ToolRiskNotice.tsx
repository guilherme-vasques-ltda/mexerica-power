import { TriangleAlert } from 'lucide-react'

import { t } from '../../i18n'

import { QuietDetails } from './QuietDetails'
import { toolRiskOf, toolRiskReason } from './tool-risk'

import type { ToolRisk } from './tool-risk'

/**
 * Why an external tool deserves attention, beside the request to use it. It changes no button
 * and shows nothing when there is no reason: silence never means the tool is safe.
 */
export function ToolRiskNotice({ risk }: { risk?: ToolRisk }) {
  const shown = toolRiskOf(risk)

  if (!shown) return null

  return (
    <div data-tool-risk="" className="mt-1.5 text-[12.5px] leading-5 text-secondary">
      <ul className="space-y-0.5">
        {shown.reasons.map((reason) => (
          <li key={reason} className="flex items-start gap-1.5">
            <TriangleAlert
              aria-hidden
              className="mt-[3px] size-3.5 shrink-0 text-status-warning"
              strokeWidth={2}
            />
            <span className="min-w-0">{toolRiskReason(reason)}</span>
          </li>
        ))}
      </ul>
      {shown.description && (
        <QuietDetails label={t('View the tool description')}>
          <p
            dir="auto"
            className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded border border-subtle p-2 text-[12px] [overflow-wrap:anywhere]"
            tabIndex={0}
          >
            {shown.description}
          </p>
        </QuietDetails>
      )}
    </div>
  )
}
