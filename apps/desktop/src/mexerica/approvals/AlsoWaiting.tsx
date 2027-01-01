import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { approvalAction } from '../chat/approval-copy'

import { whatItAsks } from './what-it-asks'

import type { AskedRequest } from './what-it-asks'

/** Other requests can be opened without answering the one on screen. */
export function AlsoWaiting({
  approvals,
  onSelect,
}: {
  approvals: readonly (AskedRequest & { waitId: string; toolCallId: string })[]
  onSelect: (waitId: string) => void
}) {
  if (approvals.length === 0) return null

  return (
    <section className="px-4 text-[12.5px] text-secondary">
      <h3 className="font-medium">{t('Waiting for approval')}</h3>
      <ul className="mt-1 flex flex-col gap-0.5">
        {approvals.map((approval) => (
          <li
            key={approval.waitId}
            data-tool-call-id={approval.toolCallId}
            className="flex items-start justify-between gap-2 break-words text-main"
          >
            <span>
              {approvalAction(whatItAsks(approval).action) ??
                t('A request that does not say what it would do')}
            </span>
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => onSelect(approval.waitId)}
            >
              {t('Review approval')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
